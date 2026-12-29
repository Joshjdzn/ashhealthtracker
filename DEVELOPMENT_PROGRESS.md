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
| M3 | Time: calendar subscriptions, recurring exceptions, planning assistant, timers | Done (see below) |
| M4 | Wealth: CSV rules, recurring detection, dashboard, connection architecture, scenarios | Done (see below) |
| M5 | Mind, Lifestyle, Goals refinement | Done (see below) |
| M6 | Intelligence engine, briefing, weekly and monthly reviews, recommendations, optional AI (left off) | Done (see below; AI stays off) |
| M7 | Visual: overview command center, shared charts, motion, light theme, mobile pass | Next |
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

### M3 — what changed
- **Calendar subscriptions** (`server/calfeeds.mjs`, routes `/api/calfeeds…`): you paste a private ICS address (Google's secret iCal address, iCloud's public link, Outlook's ICS link).
  - The server reads it once before keeping it, then every 3 hours, or on demand from Calendar → Calendars.
  - **Read-only:** events carry `sub`, open a details view (never a form), can't be dragged, and the server refuses PUT and DELETE on them with a 409.
  - **The address is a credential:** it's kept in meta `calfeeds` (not in `DATA_META`, so it's out of backups, exports and the off-site copy). The page only sees the host. It's never logged, and errors are reported without it.
  - **SSRF guard:** https only (webcal becomes https), no credentials in the URL, port 443, and every resolved address must be public, checked again at connect time through a custom `lookup` so DNS can't switch it. At most 3 redirects (each checked), 15 s and 5 MB.
  - Stable ids per (subscription, UID, occurrence) mean no duplicates. Vanished events are removed; a failed refresh keeps the last good copy and shows the error. Pause, resume and disconnect (which removes its events) are available.
  - UTC times are converted to the owner's time zone (from notification settings) and tagged, so every device shows them right.
- **.ics reading:** `EXDATE`, `RECURRENCE-ID` (a changed occurrence becomes its own event and the series skips that date) and `COUNT` are now supported.
- **Calendar:**
  - Clicking a repeating event offers *edit only this one* (a one-off with `of`/`ofDate`; the series skips the date once it's saved), *skip this one*, *edit the series* or *delete the series* (with the occurrences changed on their own).
  - Dragging an occurrence asks whether it moves only that one or the whole series (weekly days move along).
  - Overlapping events get an amber outline, with a count in the day header.
  - Hours shown (all, 6–22, 7–20 or 8–18; events outside the range are listed with their time, never dropped) and a Mon–Fri work week, both saved in `hq.calendar`.
  - Event search across a year either side; an event details view (when, where, time zone, overlaps, notes); a time-zone field on events.
- **Planning assistant** (`js/hq/planner.js`, on Plan & review):
  - Shows scheduled, available, estimated, recorded and unrecorded time as separate, labelled numbers.
  - Suggests what could fit in the open windows ("Block it" sets an Ash HQ task block only).
  - Observations, each with its basis: overlaps, back-to-back events with no break, estimates over the open time, unestimated tasks, focus windows, focus blocks with meetings in them, short tasks to batch, deadline risk over the next 7 days, and recorded work vs personal time (only with 5 or more entries).
  - Past days show scheduled vs recorded; days off plan nothing.
- **Time log:**
  - Start a timer from what's happening now, today's tasks, or a recent category and project (linked by `taskId`/`eventId`).
  - Finished events nothing covers are offered as "Record it" and never recorded automatically (`from: "event"`).
  - Overlapping entries are flagged; unclassified entries can be filed in bulk; tasks show estimated vs recorded.
- **Leverage:**
  - Categories get an optional class (strategic, creative, routine operations, admin, meetings, could be delegated, could be automated, personal).
  - Recorded hours by class over 4 weeks, with a strategic vs operational trend over 8 weeks; weeks with nothing recorded are shown as empty, not zero.
  - Reclaimable time comes from your opportunities and from hand-off-able classes, with an optional hourly value labelled as your assumption.
  - Bottlenecks are opportunities marked as needing you; automation candidates are repeated manual tasks and "automate" opportunities.
- **Tests:** `test/hqfeeds.test.js` (SSRF guards, the address never reaching the page or a backup, refresh without duplicates, a failed refresh keeping events, read-only enforcement, disconnect, EXDATE/RECURRENCE-ID/COUNT), plus additions to `test/hqtime.test.js` (occurrences, series moves, conflicts, the planner).

### M4 — what changed
- **Import intelligence** (`js/hq/wealthintel.js`, pure and tested):
  - Merchant names are normalised ("SQ *BLUE BOTTLE #12 OAKLAND CA" → "Blue Bottle").
  - Your rules (contains / starts with / is → category, kind, rename, one-off) come first, then how you sorted the same merchant before. Each category records where it came from (`catBy`: you, rule, history, bank); **one you set yourself is never changed**.
  - Transfers between your accounts and card payments are matched as pairs (`pairId`), so neither side counts.
  - Money back from a merchant you paid in the last 90 days is suggested as a refund.
  - Reconciliation per account compares the transactions between two balances with the change.
- **CSV import:**
  - The columns are remembered per bank (by header signature), with the account.
  - The preview shows how many were sorted by rules or history, matched pairs and likely refunds, each with an opt-out.
  - An import record in `hq.wealth.imports` (file, account, date range, counts) feeds Import history. Undo removes the import and puts back anything it matched.
- **Transactions:** select rows for bulk changes (category, kind, one-off, delete, make a rule); a "possible duplicates" filter; the reason a category was chosen on each row; a "Your rules" card with "Apply to existing" (never touching yours).
- **Recurring charges** (Budget & bills):
  - Detected from transactions: same merchant, a steady rhythm, a similar amount. Each shows frequency, next charge, yearly cost, price rises and unusual charges.
  - *Confirm* makes a bill with `merchantKey`; *Not a subscription* dismisses it; *I've stopped it* only updates your records. Nothing is ever cancelled or paid.
- **Dashboard:**
  - Income and spending over 12 months, where a month with no transactions is shown as unknown (and left out of averages), the current month is marked partial, and clicking a month drills down.
  - What you hold by type, and how complete it is: stale balances, last import, uncategorised expenses.
  - Business accounts (new `scope` on accounts) are kept apart from personal totals unless you include them.
- **Connections:** a list of read-only aggregators Ash HQ could use (SimpleFIN, Plaid, GoCardless), each "Not set up" with what it needs. Nothing connects; the intended design (token on the server, same import pipeline, status, revocable) is documented in `CONNECTORS`.
- **Scenarios:** baseline, conservative and alternative side by side, covering income, business income, spending, return, inflation, years, a major purchase and debt with interest and payment (`projectPlan`).
  - Starting numbers come from your records (labelled); conservative starts more cautious.
  - Results are in today's money, with when you'd be debt-free and the lowest savings point (running out is shown).
  - Your numbers save quietly to `hq.wealth.scenarios`.
- **Settings cleaned in `cleanHQ`:** `wealth.rules`, `mappings`, `imports`, `dismissed`, `includeBusiness` and `scenarios` (all part of `hq.wealth`, so kept off-site unless finance is allowed).
- **Tests:** `test/hqwealthintel.test.js`.

### M5 — what changed
- **Journal:**
  - A month calendar of the days you wrote (a record, not a streak), with a day opening its entry or starting one for that day.
  - Tag filter chips, and your own templates (a name and questions; entries keep the questions they were written with).
  - Markdown preview for free entries (`miniMarkdown`: escaped first, formatting only, no links, images or HTML).
  - Optional reminders for journal and meditation at a time you choose (`hq.mind.reminder`). They only fire on days you haven't written or meditated, and never quote anything (rules `hq.journal`, `hq.meditate`).
- **Meditation:** any length (1–180 minutes), not just the presets.
- **Learning:** a topic has an aim and can belong to a goal. Its activity shows notes in the last 30 days, notes in review and due, and time recorded (time entries naming the topic), as progress from activity rather than a score.
- **Decisions:** a reasoning field ("Because…").
- **Home:** optional "whose" label on home tasks and supplies (Me, Shared, a name).
- **Travel:** "Before you go" tasks linked to a trip (due the day before), spending from transactions linked to the trip against its budget, and a "Looking back" note after the trip.
- **Goals:** dependencies ("Waits on", with completed ones marked) and a Timeline view (start to target, measured progress, dated milestones, today's line; undated goals counted).
- **Form builder:** a `multi` field type (checkbox groups).

### M6 — what changed
- **Intelligence engine** (`js/hq/insights.js`): patterns compare two groups of days (with and without), never claim a cause, and need at least 5 days in each group plus an effect size of 0.4 or more; weaker ones are counted as checked, not shown. Each result is labelled fact, calculation, estimate or pattern, with its date range, observation counts, the assumption behind it and data completeness. Current checks:
  - sleep and focus;
  - heavy work days and personal time;
  - scheduled vs recorded time;
  - travel and habits;
  - travel and spending;
  - reading and learning notes;
  - home-task time (an estimate);
  - habits behind each goal.

  Journals are never read.
- **Insights page** (`#/insights`, Overview): suggestions from your records with expand, Useful, Later (a week), Not relevant, Dismiss, and switch a kind off (`hq.recs`). A dismissed suggestion returns only if its numbers (`sig`) change, and kinds you rate useful come first. Patterns are listed with their basis. In sample mode it's clearly labelled as sample.
- **Monthly review** (`#/month`): each department's month in facts. An unfinished month is flagged "in progress" and isn't compared; rows with data for under half the month are faded.
- **Briefing:** "More about today" folds out today's priorities, how the day fits, habits due, what needs a look and the top suggestion.
- **Optional AI:** stays off. No records are sent anywhere; the engine runs in the browser.
- **Tests:** `test/hqinsights.test.js`, additions to `test/hqmind.test.js` (Markdown safety, reminders), and `test/syntax.test.js`. That last one parses every client and server module, because a syntax error in a view module (which other tests don't import) blanks the whole app. It caught one during this milestone.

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
- **Live calendar subscriptions** are built (M3) and do nothing until the owner pastes a private ICS address. Google Calendar's OAuth API isn't used: it would need a Google Cloud project, consent screen and verification. The secret iCal address gives the same read-only view without that.

## Next action
M7: visual work (a light theme with system, dark and light persisted; shared chart interactions; mobile pass), then M8: Automation Center, then M9: QA, smoke test and the Sprint 02 review archive.

## Tests
`npm test` passes 390/390 (the Sprint 01 suites, plus `hqintegrity`, `hqmoney`, `hqsetup`, `hqfeeds`, `hqwealthintel`, `hqinsights` and `syntax`).

## Known issues
- A save queued while offline is resent as it was. A newer edit to the same record is queued after it, so the last one wins.
- The "Saving…" pill only covers saves made through `commit`/`deliver`. A few Health-side writes that call the API directly (achievement acknowledgements, push subscription) aren't counted; they're not record data.
