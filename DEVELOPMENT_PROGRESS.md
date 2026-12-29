# Development progress

Read this first when resuming. It's updated after each milestone. Permanent rules are in `CLAUDE.md`.

- **Sprint:** 01. Turning Ash Health Tracker into Ash HQ, following the owner's master development prompt.
- **Branch:** `claude/trusting-bardeen-kysq1o`. Railway auto-deploys every push, so push only verified milestones.
- **Last stable deployed commit:** see `git log`; milestone 2–3 (design system, shell, Overview) is the first HQ push.

## Status by milestone

| # | Milestone | Status |
|---|---|---|
| 1 | Foundation: record layer (`js/hq/records.js`), recurrence (`js/hq/recur.js`), server wiring (items, `PUT /api/hq`, backups, export and import, off-site privacy filter) | Done |
| 2 | Design system, shell (rail, phone tab bar, quick add, ⌘K palette) and the ASH/HQ rebrand (manifest, icons, sign-in page) | Done. Verified at 1440 and 390. |
| 3 | Overview page, and existing pages redesigned to the new system | Done. Overview built; every Health page, Grooming, Reading, Achievements, Notifications and Settings checked in the new theme. Unbuilt department pages show an honest "Not built yet" page. |
| 4 | Time: dashboard, calendar, tasks, time log, planning, leverage, insights | Done. Calendar (day/week/month/agenda, drag and resize for one-off events, click-to-add, source filters, `.ics` import as read-only copies), tasks (inbox/today/upcoming/ideas/done/archived, quick capture, repeats, subtasks, estimates), time log (live timer, manual entries, categories editor, planned vs recorded), plan & review (day priorities and exceptions, week priorities and review, time-block template with starters, work week), leverage (estimates labelled), dashboard with transparent insights. |
| 5 | Mind: dashboard, journal, meditation, learning with spaced review, decisions, reading additions | Done. Dashboard (reading, mindfulness, journal days as a count, review queue, time-of-day reflection prompts), meditation timer with optional end tone that logs sessions, private journal (free/morning/evening, autosave without redraws, search, Markdown export, per-entry delete, editable questions), learning (topics, notes, spaced review session), decisions (open/review due/reviewed). |
| 6 | Lifestyle: home care, maintenance, supplies, admin and renewals, travel, people and experiences | Done. Dashboard; home care by when or by area with done/skip (skips and optional/paused never count as missed) and a 30-day count; appliances with maintenance intervals, warranties and service history; supplies with a shopping list, stock levels and checklists (templates); admin renewals that roll forward when renewed (reminders only, no documents); travel with itinerary, reservations, packing from templates (travel days set the time-block template aside); people and experiences, never scored. |
| 7 | Wealth: accounts, transactions with CSV import, budgets and bills, net worth, savings goals, scenarios | Done. Dashboard (calculated net worth with assets/liabilities/liquid and a month-end trend, this month's cash flow, bills, savings goals, stale balances, business metrics entered by hand); accounts with dated balance history and an honest "Not connected" bank status; transactions by month with filters, search and category totals; CSV import with column mapping, date-order and sign handling, preview, duplicate detection and whole-import undo; budgets that keep their history; bills with monthly commitments; savings goals from an account or contributions; scenarios that are plain arithmetic on your assumptions. |
| 8 | Goals: goals, habits linked to existing data, milestones, achievements | Done. Goals by status with progress from milestones, logged numbers or linked numbers (weight, reading, books, savings, net worth, focus), a time-elapsed mark shown as context, inline milestones and logging, completion with a reflection, and automatic revisions when a target changes. Habits counted from existing data or ticked/entered by hand, a 7-day strip that distinguishes done, not yet recorded and not asked for, weekly targets judged per week. Weekly review page (`#/review`) with the week's facts, your review, habits, milestones and next week. |
| 9 | Intelligence: global calendar sources, search, notifications, daily briefing, weekly review, insights, business metrics | Done. Calendar gathers every department's dated items; ⌘K palette covers pages, actions and records (private ones only if allowed); HQ notification rules (tasks, event reminders, bills, renewals, home tasks, dates, decisions) with discreet mode for private groups; deterministic briefing on the overview; weekly review; Time insights that show their inputs; business metrics entered by hand. Settings → Ash HQ: name, departments on/off, privacy (search, discreet notifications, AI off), off-site toggles per private group with a confirmation, calendar sources. Server tests prove private groups stay out of the backup link and that a sheet restore keeps what the copy left out. |
| 10 | Refinement passes, verification, `SPRINT_REPORT.md`, `ASH_HQ_SPRINT_01_REVIEW.zip` | Done. Phone overflow check (none), render times (20–110 ms), palette records now open on their page and respect switched-off departments, overview customizing verified. Docs: `docs/SPRINT_01_REPORT.md`, `docs/PROJECT_OVERVIEW.md`, README and CLAUDE.md updated. Review archive built from the pushed commit. |

## Decisions so far
- **Storage:** new data is stored as items, one kind per record type, through the existing `/api/items/:kind/:id` route. There are no new tables. Kinds:
  - Time: task, event, timeentry, plan, leverage.
  - Mind: journal, mindful, topic, note, decision.
  - Lifestyle: chore, asset, supply, renewal, checklist, trip, person, experience.
  - Wealth: account, txn, bill, fgoal, bizmetric.
  - Goals: goal, habit.
- **HQ settings** are one meta key, `hq`, cleaned by `cleanHQ`.
- **Off-site privacy:** the backup link leaves out journal, decision, finance, people and trip records unless allowed in `hq.privacy.offsite`. Server-side snapshots still include everything, so restores are complete.
- **Routes:** Health's routes are unchanged. The old Health month grid moves from `#/calendar` to `#/history`; `#/calendar` is now the global calendar. `#/overview` is the new home, and `#/` lands there.
- **Dark theme only this sprint.** A light theme is deferred.

## Next action
Sprint 01 is complete. Start Sprint 02 from the owner's feedback on the review archive, and the open decisions in `docs/SPRINT_01_REPORT.md` (bank connections, live calendar subscriptions, external calendar writes, AI in the briefing). Suggested work: light theme, CSV category rules and recurring-transaction detection, moving one occurrence of a repeating event, cross-department insights.

Bank connections need the owner's decision (a paid aggregator and their consent), so none is set up.

Live calendar subscriptions (an ICS URL fetched by the server) need the owner's go-ahead, since such URLs usually carry a private token. `.ics` file import works now.

## Tests
`npm test` passes 343/343 (`test/hqserver.test.js` covers items, HQ settings, the off-site filter and restores; `test/hqnotify.test.js` the HQ notification rules; `test/hqgoals.test.js` covers goals, habits and revisions; `test/hqwealth.test.js` covers Wealth and CSV import; `test/hqlifestyle.test.js` covers Lifestyle; `test/hqmind.test.js` Mind; `test/hqtime.test.js` covers records, recurrence, events, tasks, the time log, leverage, the calendar and `.ics` import).

## Known issues
- Fixed in passing: the forecast "what if" and grocery forms used inline `onsubmit` handlers the CSP blocks, so Enter could reload the page. They now have no-op form handlers.
- Sample mode is decided by "no Health days yet" (unchanged from Health). Saving a real HQ record ends it for the visit; a reload with still no days brings the samples back, but only for kinds with no real records.
- HQ action names are prefixed `hq-` (`hq-new`, `hq-edit`, …) because `rec-new`/`rec-edit` already belong to recipes.
