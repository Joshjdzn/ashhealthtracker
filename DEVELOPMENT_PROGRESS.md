# Development progress

Read this first when resuming. It's updated after each milestone. Permanent rules are in `CLAUDE.md`.

- **Sprint:** 02, "Automation, intelligence & premium refinement" (milestones M1–M9 below).
- **Branch:** `claude/trusting-bardeen-kysq1o`. Railway auto-deploys every push, so push only verified milestones.
- **Last stable deployed commit:** see `git log`. Each milestone is pushed only after `npm test` and a browser check.

## Sprint 02 status

| # | Milestone | Status |
|---|---|---|
| M1 | Data integrity, reliability & privacy | Done (see below) |
| M2 | Setup Center, optional templates, progressive suggestions | Done (see below) |
| M3 | Time: calendar subscriptions, recurring exceptions, planning assistant, timers | Next |
| M4 | Wealth: CSV rules, recurring detection, dashboard, connection architecture, scenarios | Pending |
| M5 | Mind, Lifestyle, Goals refinement | Pending |
| M6 | Intelligence engine, briefing, weekly and monthly reviews, recommendations, optional AI (left off) | Pending |
| M7 | Visual: overview command center, shared charts, motion, light theme, mobile pass | Pending |
| M8 | Automation Center in Settings | Pending |
| M9 | QA, smoke-test script, performance, Sprint 02 review archive | Pending |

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
- **Live calendar subscriptions** need the owner to paste a private ICS URL. The server-side fetch is built in M3 but stays off until a URL is added.

## Next action
M3: Time. Server-side read-only ICS subscriptions (SSRF-safe, URL kept on the server), editing one occurrence of a repeating event, the planning assistant, and timer improvements.

## Tests
`npm test` passes 367/367 (the Sprint 01 suites, plus `hqintegrity`, `hqmoney` and `hqsetup`).

## Known issues
- A save queued while offline is resent as it was. A newer edit to the same record is queued after it, so the last one wins.
- The "Saving…" pill only covers saves made through `commit`/`deliver`. A few Health-side writes that call the API directly (achievement acknowledgements, push subscription) aren't counted; they're not record data.
