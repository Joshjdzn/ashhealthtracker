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
| 7 | Wealth: accounts, transactions with CSV import, budgets and bills, net worth, savings goals, scenarios | Not started |
| 8 | Goals: goals, habits linked to existing data, milestones, achievements | Not started |
| 9 | Intelligence: global calendar sources, search, notifications, daily briefing, weekly review, insights, business metrics | Not started |
| 10 | Refinement passes, verification, `SPRINT_REPORT.md`, `ASH_HQ_SPRINT_01_REVIEW.zip` | Not started |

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
Wealth department: accounts with dated balances, transactions with CSV import (column mapping, preview, duplicate detection, undo), transfers and card payments kept out of spending, budgets and bills, net worth (liquid vs not), savings goals, transparent scenarios. No bank passwords, no connections faked, no financial actions. Logic in `js/hq/wealth.js`.

Live calendar subscriptions (an ICS URL fetched by the server) need the owner's go-ahead, since such URLs usually carry a private token. `.ics` file import works now.

## Tests
`npm test` passes 315/315 (`test/hqlifestyle.test.js` covers Lifestyle; `test/hqmind.test.js` Mind; `test/hqtime.test.js` covers records, recurrence, events, tasks, the time log, leverage, the calendar and `.ics` import).

## Known issues
- Fixed in passing: the forecast "what if" and grocery forms used inline `onsubmit` handlers the CSP blocks, so Enter could reload the page. They now have no-op form handlers.
- Sample mode is decided by "no Health days yet" (unchanged from Health). Saving a real HQ record ends it for the visit; a reload with still no days brings the samples back, but only for kinds with no real records.
- HQ action names are prefixed `hq-` (`hq-new`, `hq-edit`, …) because `rec-new`/`rec-edit` already belong to recipes.
