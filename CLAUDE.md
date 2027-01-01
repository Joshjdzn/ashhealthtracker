# Ash HQ: working notes for Claude Code

Ash HQ (formerly Ash Health Tracker) is a **single-user personal operating system** with departments: Overview, Health, Appearance, Time, Mind, Wealth, Travel, Lifestyle and Goals. It belongs to one owner, for private use, and has no multi-user, billing or public sign-up.

Sprint progress lives in `DEVELOPMENT_PROGRESS.md`. Read it first when resuming.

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
  - `registry.js`: where departments register pages, acts, forms, panels, save hooks, form drafts, nav counts and quick actions; also `saveRecord` (with `quiet` for autosave), `deleteRecord`, `patchRecord` and `saveHQ`. Generic record acts are `hq-new`, `hq-edit`, `hq-del`, `hq-set`, `hq-archive` (not `rec-*`: those belong to recipes).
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
  - A page can export `mount(view, ctx)`, called after each draw (live clocks, drag, autosave). In-page state such as a calendar view or a task list lives in the address (`H.setRouteParams`), which redraws without a scroll jump.
- **Your day ends at 3 AM** (prefs `dayStart`). Anything tracked uses that day: `todayKey`/`ctx.today` on the client, `dayKey(instant)` and `dayMinutes()` in `js/hq/recur.js`, and `ownerDay(store)` on the server (its clock is UTC). `localKey` in `time.js` is the calendar date, only for placing things on the calendar. Don't derive a tracking date from `toISOString()` or the bare clock.
- **Server-side HQ:** `server/notify-hq.mjs` holds the HQ notification rules (discreet for private groups); `server/app.mjs` filters the off-site backup link with `offsiteHidden`.
- **Outside requests to supplied addresses** (ICS links, SimpleFIN) go through `server/netguard.mjs`: https on 443, public names only, every resolved address checked on the connection, and no redirects unless allowed. Don't fetch a user-supplied URL any other way.
- **Sign-in (Sprint 06):** sessions live on the server (`server/authcore.mjs`; the cookie is `s2.<id>.<secret>`, only a keyed fingerprint is stored). Two-step sign-in (`server/totp.mjs`), passkeys (`server/passkeys.mjs`, SimpleWebAuthn pinned) and the pages and `/api/security/*` routes (`server/authflow.mjs`). A sensitive route calls `recent(req, res)` (in `server/app.mjs`) and returns if it answered 403 `{ reauth }`; the page's API client asks and retries (`js/hq/authui.js`), and download links to `/api/` check first. Log security events with `secLog(type, detail, req)`, never with secrets. Every write with a cookie is refused if it's cross-site (`crossSite`). New routes go after the sign-in check; `test/s6content.test.js` fails if one answers without a session.
- **Encryption at rest:** the vault (`server/vault.mjs`) seals credentials and document files. `server/sealext.mjs` seals the ext collections listed in `SEALED_COLLS` (email, drafts, receipts, the automation log, the Ask Ash record), with keyed-token search. A new ext collection holding outside or personal text belongs in that list. `server/rekey.mjs` moves sealed data to the key in use. Records, days, personal settings and photos are encrypted only when the owner switches it on (`server/sealrec.mjs`, Privacy & security); the store wrapper seals on write when on and always opens on read, so code above it never changes. Per-purpose keys come from `vault.domain(name)`; bind sealed values to their row (associated data). Upload tokens, backup links and API keys are always sealed. Say exactly what's encrypted; don't claim more (kinds, ids, dates and counts stay readable). `ASH_TEST_SEAL_RECORDS=1 npm test` runs the suite with every write sealed.
- **New record kinds** are stored as items (`PUT /api/items/:kind/:id`). Kind names must be lowercase letters only. Adding one means a schema in `records.js` only; the server, backups, export and import pick it up from `KIND_IDS`.
- **HQ settings** are meta key `hq`, written with `PUT /api/hq` and cleaned by `cleanHQ`.
- **Sleep is manual-only by default.** Apple Health's nights reach a day only when the owner switches on `prefs.appleSleep` (Settings → Apple Health); they're stored in the Apple bucket, fill only days with no logged sleep (`src.bed = "apple"`), and never count for achievements.
- **Health code is stable.** Don't rewrite it for tidiness. Keep its routes (`#/today`, `#/weight`, `#/grooming`, `#/reading`, …), the auth cookie, `/api/ingest` and the backup formats unchanged.

## Data integrity rules (non-negotiable)
- Missing is not zero, and missing is not failure.
- Future items aren't done. Cancelled, paused, optional or not-yet-due items never count as missed.
- Store facts (completions, entries, balances on a date) and calculate the rest, so changing a goal never rewrites history.
- Calculated, estimated and recorded values are labelled as such. Demo/sample records (id prefix `demo_`, only in sample mode) are never saved and never mixed with real data.
- Health safeguards stay: nothing encourages under-eating, excessive exercise or unsafe hydration. No medical, psychological or relationship judgements. Journals are never scored.

## Privacy and backups
- Backups use explicit lists: `DATA_META` and `DATA_ITEMS` in `server/backup.mjs` (`DATA_ITEMS` includes every HQ kind). When adding persistent data, confirm it's in backups, export, import and restore.
- Sensitive groups (journal, private decisions, finance, relationships, travel) are **left out of the off-site backup link and the Google Sheet** unless the owner allows them under Settings → Ash HQ → Off-site copies (`hq.privacy.offsite`). A restore from that copy only adds or updates records and keeps money settings it lacks, so nothing private is removed.
- Never expose credentials in responses, client code, logs or archives. External integrations must be read-only, show their connection status and be revocable. Never fake a connection.

## Workflow
1. Read the code involved.
2. Implement.
3. Run `npm test` (node:test, about 6 seconds).
4. Check in a browser with Playwright at desktop (1440) and phone (390) widths, using a scratch `DATA_FILE` in sample mode.
5. Update the docs.
6. Commit.
7. Push only stable, verified milestones to `claude/trusting-bardeen-kysq1o`: Railway auto-deploys that branch to production.

There are no pull requests or review gates.

## Design principles
- Bespoke and premium, not a dashboard template.
- Each department has an accent (`--a-<dept>` tokens in `css/theme.css`).
- Motion is purposeful and interruptible, and respects reduced motion. It goes through `js/motion.js` (animate only what changed; opt in with `data-count`, `data-fill`, `.oring .arc`, `data-level`) and the tokens in `css/os.css`; Personalize sets Full, Subtle or Off per device. See `docs/DESIGN_SYSTEM.md`.
- Don't put an `<aside>` in page or panel content: the global `aside` style is the app's sidebar and hides it on phones. Use a `div` with `role="complementary"`.
- The page's policy blocks outside images (`img-src 'self' data: blob:`). Use `ownImage()` (travelview.js) for user-supplied image links; it keeps only Ash HQ's own images and encodes them for CSS.
- New styles go in `css/os.css`, written in tokens so both themes follow. Don't hand-edit `css/light-app.css` (it's generated). Before naming a class, grep `css/app.css` and `css/theme.css` for it: short names like `.cf`, `.gw` and `.rf` were already taken by Health styles and broke new widgets.
- Times go through `timeText` in `kit.js`, which follows the 12/24-hour clock in Personalize.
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
