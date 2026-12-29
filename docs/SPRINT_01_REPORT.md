# Ash HQ: Sprint 01 report

Sprint 01 turned Ash Health Tracker into **Ash HQ**, a personal operating system with eight departments, while keeping every Health page, route, data format, the auth cookie, `/api/ingest` and the backup formats unchanged.

All work is on `claude/trusting-bardeen-kysq1o` and was pushed in eight verified milestones (Railway deploys each push). `npm test`: **343 passing** (283 before the sprint, 60 new).

## What shipped

| Milestone | Commit | Summary |
|---|---|---|
| Foundation | `1a88bc6` | One schema per record kind (`js/hq/records.js`, 25 kinds), recurrence engine, HQ settings (`meta.hq`, `PUT /api/hq`), every kind in backups, export, import and restore; off-site filter for private groups. |
| Design system, shell, Overview | `8baf018` | A new visual identity (ink surfaces, Geist and Instrument Serif, one accent per department, no glass or glow), department rail, phone tab bar and sheet, ⌘K palette, quick add, keyboard shortcuts, the Overview, rebranded manifest, icons and sign-in page. Every existing page restyled. |
| Time | `69a7482` | Calendar (day/week/month/agenda, drag and resize, click to add, source filters, `.ics` import), tasks, time log with a live timer, plan & review with time-block templates and exceptions, leverage, dashboard insights. |
| Mind | `60c0cba` | Dashboard, meditation timer, private journal with autosave, search and export, learning with spaced review, decision journal. |
| Lifestyle | `d460d74` | Home care and maintenance, supplies and checklists, admin renewals, travel (itinerary, reservations, packing templates), people and experiences. |
| Wealth | `008c0b0` | Net worth from recorded balances, accounts, transactions with CSV import (mapping, preview, duplicates, undo), budgets that keep their history, bills, savings goals, scenarios. |
| Goals and review | `4bf29d2` | Goals with milestones, linked numbers and automatic revisions; habits linked to existing data; the weekly review. |
| Intelligence and settings | `45b0655` | Settings → Ash HQ (name, departments, privacy, off-site toggles, calendar sources); HQ notifications with discreet mode; restore keeps money settings; privacy tests. |

## How the master prompt's rules were kept

**Data integrity**
- Missing is never zero: net worth leaves out accounts without a balance and lists them; the weekly review counts only health goals that had data; habits show "nothing recorded" apart from "not met".
- Future, cancelled, optional, paused, skipped and not-yet-due items never count as missed (home tasks, habits, renewals, tasks).
- Facts are stored, the rest calculated: balances on dates, completion dates, contributions, time entries. Budgets apply from their month on; a changed goal target becomes a revision.
- Labels: calculated (net worth, cash flow, commitments), estimated (task estimates, leverage savings, scenarios) and recorded (balances, entries) are marked where shown.
- Sample records carry `demo_` ids, are never sent to the server, are marked "Sample data" in every department header, and are never mixed into a kind that has real records. Derived records of samples (the next occurrence of a repeating sample task, a journal entry written in sample mode) stay samples.

**Privacy and security**
- Journal, decisions, money, people and trips are left out of the off-site backup link and the Google Sheet unless allowed per group (with a confirmation). Server tests prove it, and prove a restore from that copy removes or resets nothing.
- No bank logins, no fake connections: accounts show "Not connected"; CSV import is the only automatic route in.
- No Ash HQ record is sent to an AI service; the journal says so on its page.
- Notifications about bills, birthdays and decisions are discreet by default (they don't name the item).
- Static serving allows only `css/*.css`, `js/*.js` and `js/hq/*.js` (tested); no credentials in client code or logs.
- Health safeguards unchanged; journals and decisions are never scored or judged.

## Decisions made without asking (routine)
- Dark theme only this sprint; a light theme is deferred.
- `#/calendar` became the Ash HQ calendar; Health's month grid moved to `#/history` (`#/health-calendar` redirects there).
- Generic record actions are named `hq-*` because `rec-new`/`rec-edit` already belonged to recipes.
- Travel days set the time-block template aside, like a day marked off.
- HQ settings save in sample mode too (they aren't sample data).
- Unbuilt pages were never shipped as fakes; during the sprint they showed "Not built yet".

## Waiting on the owner (permission, money or personal information)
1. **Bank connections.** A read-only connection needs an aggregation service (most are paid) and your consent. Nothing is set up; CSV import covers the gap.
2. **Live calendar subscription.** Fetching an ICS URL on the server works technically, but such URLs usually carry a private token. `.ics` file import works now; say if you want URL subscriptions.
3. **Writing to external calendars.** Not built; needs your go-ahead and credentials.
4. **AI in the briefing or weekly review.** The briefing is deterministic. An AI summary would be opt-in, never include the journal, and needs your decision.
5. **Real data.** Balances, accounts, budgets, categories and routines are yours to enter; every list is configurable in settings.

## Known limitations
- Recurring events can't be dragged (by design): change the series in its form.
- `.ics` import copies simple repeat rules; complex ones import as a single event with a note.
- Sample mode follows the original Health rule (no Health days yet). Saving a real HQ record ends it for that visit.
- The command palette indexes up to the latest 3,000 transactions.

## Verification
- `npm test` (node:test), 343 tests, about 7 seconds.
- Every route checked in Chromium with Playwright at 1440 and 390 wide, in sample mode and with real data, for console errors, phone overflow (none) and render time (20–110 ms per page).
- Interaction scripts: palette, quick add, record forms, calendar drag and click-to-add, timer, task capture, journal autosave (focus kept, nothing sent in sample mode), meditation timer, spaced review, CSV import, re-import duplicates and undo, home and supplies ticks, renewals, packing, goal milestones and completion, habits, settings saves, departments switched off.

## Next sprint, suggested
- Light theme; per-department empty-state onboarding.
- Recurring transactions detection and category rules for CSV imports.
- Calendar: recurring-event exceptions (move one occurrence).
- Insights across departments (sleep vs focus, spending vs travel), each showing its inputs.
- Owner decisions above.
