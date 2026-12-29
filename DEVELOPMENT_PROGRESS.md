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
| 4 | Time: dashboard, calendar, tasks, time log, planning, leverage, insights | Not started |
| 5 | Mind: dashboard, journal, meditation, learning with spaced review, decisions, reading additions | Not started |
| 6 | Lifestyle: home care, maintenance, supplies, admin and renewals, travel, people and experiences | Not started |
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
Time department (`js/hq/timeview.js` or similar): dashboard, calendar (day/week/month/agenda), tasks, time log with a running timer, planning, leverage. Logic already exists in `js/hq/time.js`; demo records in `js/hq/demo.js`.

## Tests
`npm test` passes 283/283. New HQ logic has no tests yet; they're planned with each department.

## Known issues
- The Health → On track? page logs one CSP warning (an inline handler blocked). It predates Ash HQ; nothing visible breaks.
- HQ action names are prefixed `hq-` (`hq-new`, `hq-edit`, …) because `rec-new`/`rec-edit` already belong to recipes.
