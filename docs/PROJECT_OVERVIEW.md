# Ash HQ: project overview

Ash HQ is a private, single-owner personal operating system: one installable web app for Health, Appearance, Time, Mind, Wealth, Lifestyle and Goals, with an Overview that ties them together. It tracks, explains and suggests; it never makes major decisions for its owner. It grew out of Ash Health Tracker, whose Health pages carry on unchanged inside it.

## Principles
- Simplify life: automatic where possible, manual entry as the fallback, nothing entered twice (habits and goals read data other departments already keep).
- Configurable, not hardcoded: categories, routines, schedules, budgets and prompts live in settings.
- Honest numbers: missing is not zero, future is not done, rest is not failure; calculated, estimated and recorded values are labelled.
- Private by default: journals, decisions, money, people and trips stay on the server unless the owner lets a group out.
- Desktop and phone equally: a rail on desktop, a tab bar and sheets on phones; it installs as a PWA.

## Stack
- **Server:** Node 20+, the built-in `http` module, plain ES modules, no framework and no build step (`server.mjs`, `server/`).
- **Storage:** Postgres JSONB on Railway (tables `days`, `meta`, `items`, `snapshots`, `photos`) or a single JSON file locally.
- **Client:** `index.html`, `js/*.js` (Health), `js/hq/*.js` (Ash HQ), `css/app.css` (layout) and `css/theme.css` (the design system). Pages are HTML strings rendered into `#view`; events are delegated through `data-act` and `data-form`.
- **Dependencies:** `pg`, and `@anthropic-ai/sdk` for the optional AI food estimates.

## Folder map
```
server.mjs                 entry: reads env, opens storage, starts the app
server/app.mjs             routes, auth, static files, items API, HQ settings, backup link filter
server/backup.mjs          snapshots, export format, DATA_META / DATA_ITEMS lists
server/notify*.mjs         notifier, Health rules, Ash HQ rules (notify-hq.mjs)
js/app.js                  client: state, render loop, actions, dialogs
js/views.js, js/*view.js   Health pages
js/hq/records.js           schemas for every Ash HQ record kind, HQ settings, privacy groups
js/hq/recur.js             dates and recurrence
js/hq/registry.js          how departments plug in; save/delete/patch helpers
js/hq/shell.js             rail, palette, quick add, shortcuts
js/hq/*.js                 department logic (pure) and pages (…view.js)
css/theme.css              tokens, components, departments, motion, phone layout
test/*.test.js             node:test suites (343 tests)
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

## Running it
```sh
npm install
npm start      # http://localhost:5173, no password, data in data/local.json (sample data until a Health day exists)
npm test
```
On Railway: set `APP_PASSWORD`, `SESSION_SECRET` and `DATABASE_URL`; the branch `claude/trusting-bardeen-kysq1o` deploys on push.

## Status
Sprint 01 (this archive) built every department. See `SPRINT_REPORT.md` for what shipped and what waits on the owner, and `DEVELOPMENT_PROGRESS.md` for the running status.
