# Ash HQ: project overview

Ash HQ is a private, single-owner personal operating system: one installable web app for Health, Appearance, Time, Mind, Wealth, Lifestyle and Goals, with an Overview that ties them together. It tracks, explains and suggests; it never makes major decisions for its owner. It grew out of Ash Health Tracker, whose Health pages carry on unchanged inside it.

## Principles
- Simplify life: automatic where possible, manual entry as the fallback, nothing entered twice (habits and goals read data other departments already keep).
- Configurable, not hardcoded: categories, routines, schedules, budgets and prompts live in settings.
- Honest numbers: missing is not zero, future is not done, rest is not failure; calculated, estimated and recorded values are labelled.
- Private by default: journals, decisions, money, people and trips stay on the server unless the owner lets a group out.
- Desktop and phone equally: a rail on desktop, a tab bar and sheets on phones; it installs as a PWA. Dark, light or follow the system.
- Honest automation: the Automation Center shows what's actually connected and running; nothing pretends to sync.

## Stack
- **Server:** Node 20+, the built-in `http` module, plain ES modules, no framework and no build step (`server.mjs`, `server/`).
- **Storage:** Postgres JSONB on Railway (tables `days`, `meta`, `items`, `snapshots`, `photos`) or a single JSON file locally.
- **Client:** `index.html`, `js/*.js` (Health), `js/hq/*.js` (Ash HQ), `css/app.css` (layout), `css/light-app.css` (its light-theme colours, generated) and `css/theme.css` (the design system, both themes). Pages are HTML strings rendered into `#view`; events are delegated through `data-act` and `data-form`.
- **Dependencies:** `pg`, and `@anthropic-ai/sdk` for the optional AI food estimates.

## Folder map
```
server.mjs                 entry: reads env, opens storage, starts the app
server/app.mjs             routes, auth, static files, items API, HQ settings, backup link filter
server/backup.mjs          snapshots, export format, DATA_META / DATA_ITEMS lists
server/notify*.mjs         notifier, Health rules, Ash HQ rules (notify-hq.mjs)
server/calfeeds.mjs        read-only calendar subscriptions (secret iCal addresses, SSRF-guarded)
js/app.js                  client: state, render loop, actions, dialogs
js/views.js, js/*view.js   Health pages
js/hq/records.js           schemas for every Ash HQ record kind, HQ settings, privacy groups
js/hq/recur.js             dates and recurrence
js/hq/registry.js          how departments plug in; save/delete/patch helpers
js/hq/shell.js             rail, palette, quick add, shortcuts
js/hq/*.js                 department logic (pure) and pages (…view.js)
js/hq/chart.js             the shared chart (gaps for missing data, scrub, compare, drill-down)
js/hq/automation*.js       the Automation Center: statuses from real facts, and its page
js/hq/insights*.js         the intelligence engine and the Insights page
js/hq/setup*.js            the Setup Center and optional templates
js/theme.js, theme-boot.js System / Dark / Light, applied before first paint
css/theme.css              tokens (dark and light), components, departments, motion, phone layout
css/light-app.css          generated: light versions of app.css's colours
scripts/light-theme.mjs    regenerates css/light-app.css (npm run light-theme)
scripts/smoke.mjs          browser smoke test of every page (npm run smoke)
test/*.test.js             node:test suites (402 tests)
```

## Data model
- **Health days:** one record per date with separate buckets for manual entries, Apple Health and legacy data (`js/sources.js` decides what each metric may read).
- **Ash HQ records:** stored as items, one kind per record type, through `PUT/DELETE /api/items/:kind/:id`, checked by `cleanRecord` against the schema in `js/hq/records.js`.
  - Time: task, event, timeentry, plan, leverage
  - Mind: journal, mindful, topic, note, decision
  - Lifestyle: chore, asset, supply, renewal, checklist, trip, person, experience
  - Wealth: account, txn, bill, fgoal, bizmetric
  - Goals: goal, habit
- **HQ settings:** meta key `hq` (`PUT /api/hq`, cleaned by `cleanHQ`): profile, departments, overview layout, time categories and templates, journal prompts, home areas, money categories and budgets, calendar sources, privacy.

## Privacy and backups
- Server snapshots and the owner's exports contain everything.
- The read-only backup link (and the Google Sheet that reads it) leaves out private groups unless allowed per group in Settings → Ash HQ. Restoring from that copy adds or updates records only.
- No bank credentials are requested and no connection is pretended; no Ash HQ record is sent to an AI service.
- Notifications about private groups are discreet by default.
- Calendar subscription addresses stay on the server: the browser only ever sees a calendar's name, host and status.
- AI (an Anthropic key, if the owner adds one) is used only to read a food photo or description on request; journals and other records are never sent.

## Running it
```sh
npm install
npm start      # http://localhost:5173, no password, data in data/local.json (sample data until you add something)
npm test       # unit and integration tests (node:test)
npm run smoke  # every page in a real browser; needs Playwright (npm i -D playwright)
```
On Railway: set `APP_PASSWORD`, `SESSION_SECRET` and `DATABASE_URL`; the branch `claude/trusting-bardeen-kysq1o` deploys on push.

## Status
- Sprint 01 built every department.
- Sprint 02 (this archive) added:
  - data-integrity and privacy hardening, and honest saving (offline queue);
  - the Setup Center;
  - read-only calendar subscriptions and recurring-event exceptions, plus a planning assistant;
  - wealth import intelligence (rules, transfers, refunds, recurring charges);
  - an intelligence engine with an Insights page and monthly review;
  - the light theme and shared charts;
  - the Automation Center and a browser smoke test.

See `SPRINT_REPORT.md` for what shipped and what waits on the owner, and `DEVELOPMENT_PROGRESS.md` for the running status.
