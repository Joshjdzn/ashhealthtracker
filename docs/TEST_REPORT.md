# Test report: Sprint 09

All results are from this environment on invented data. No real Google, bank, broker, Venmo, Anthropic or Apple account was connected, and no production data was touched.

## Automated tests (`npm test`, node:test)

| Run | Result |
|---|---|
| `npm test` | **726 passed, 0 failed** |
| `ASH_TEST_SEAL_RECORDS=1 npm test` (every write encrypted at rest) | **718 passed, 0 failed, 8 skipped** (they read plaintext storage, which doesn't apply when everything is sealed) |
| `TEST_DATABASE_URL=… node --test --test-concurrency=1 test/s9jobs.test.js test/backup.test.js` (scratch Postgres) | **25 passed, 0 failed** (run one file at a time: two files sharing one scratch database interfere with each other) |
| `npm run smoke` | **All pages passed** at 1440, 1280, 390, 360 and 430 wide, dark and light, after every checkpoint |

New this sprint (62 tests in 12 files):

| File | Tests | What it covers |
|---|---|---|
| `s9teardown` | 3 | The old delayed-write race that left folders behind; `close()` flushes; `shutdown()` waits for work |
| `s9jobs` | 11 (+2 on Postgres) | Atomic writes, leases, one run across engines, backoff, recovery, pause and simulate, sync triggers, atomic apply and undo, skipped changed records, server API end to end, big batches split, headless evidence |
| `s9autopilot` | 9 | Levels, departments and the new checks (finance, travel, lifestyle, goals, relationships, admin) |
| `s9connect` | 6 | Integration catalogue and status (never "connected" without proof) |
| `s9notify` | 6 | Findings become notifications (combined, discreet), failure alerts, snooze, history |
| `s9ask` | 5 | New Ask Ash tools behind permissions; no health or private records; internal links only |
| `s9travel` | 6 | Readiness checks from records; the offline copy leaves sensitive fields out and expires; the service worker caches no data |
| `s9pwa` | 2 | A signed-out save is kept, not lost; recovery hooks |
| `s9perf` | 2 | Compression only where safe |
| `s9migration` | 3 | Pre-Sprint 09 settings; backups, restores and import with split history |
| `s9security` | 4 | Auto needs a recent sign-in; routes need a session and refuse other sites; forged approvals refused; offline script public and empty; run history sealed |
| `s9ios` | 3 | Shortcuts actions confirm first and refuse bad input; manifest shortcuts and share target |

## Browser checks (Playwright, Chromium, scratch servers)

| Check | Widths / profiles | Result |
|---|---|---|
| Autopilot page on real (invented) data: engine card, dry run, Auto after confirmation, Run now, Undo, duplicates | 1440 | Works; no console errors |
| Connections Centre | 1440, 390 | Works |
| Notifications: snooze, delivery history | 1440, 390 | Works |
| Trip readiness, Travel dashboard summary | 1440, 390 | Works |
| Offline itinerary: keep, preview, go offline (service worker page), reconnect | 1440, 390 | Works; the kept copy has no confirmation codes or costs |
| Overview: department sections, remembered open state, Customize (arrange, quick actions), trip card | 1440, 390 | Works; 3,866 px tall → 2,742 px (desktop), 6,951 → 4,605 (phone) |
| Session ends mid-edit, then sign in again; connection drops, then returns | 1280 | Both changes reached the server |
| Checklist and Plan editors, Add and start another | 1440, 390 | Works |
| Settings groups, index jumps, `?s=` links | 1440, 390 | Works; 13,724 px → 4,068 px (desktop) |
| Tap-target audit | 390 | Small targets fixed (remaining: tall chart columns and controls with invisible hit areas) |
| iPhone and iPad profiles: layout, Shortcuts actions, share target, camera button, haptics hook, offline | iPhone SE, 15 Pro, 15 Pro Max landscape, iPad Mini, iPad Pro 11 portrait and landscape | Works; no sideways scroll; no console errors |
| Performance with 27,366 invented records | 1440, 390 throttled | See `PERFORMANCE_REPORT.md` |

## Not tested
- Real devices (iPhone, iPad, Android). WebKit itself couldn't be installed here (see `IOS_COMPATIBILITY_REPORT.md`).
- Real accounts for any integration (everything is synthetic-tested; see `INTEGRATION_MATRIX.md`).
- Screen readers beyond the structure checks.
- Production data, production backups and production restores (never touched).

---

# Test report: Sprint 08

All results below are from this environment on invented data. No real Google, bank, broker, Venmo or Anthropic account was connected, and no production data was touched.

## Automated tests (`npm test`, node:test)

| Run | Result |
|---|---|
| `npm test` | **664 passed, 0 failed** |
| `ASH_TEST_SEAL_RECORDS=1 npm test` (every write encrypted at rest) | **657 passed, 0 failed, 7 skipped** (the 7 check plaintext storage and don't apply when everything is sealed) |
| `npm run smoke` | **All pages passed** at 1440, 1280, 390, 360 and 430 wide, dark and light, after every checkpoint |

Sprint 08 added 42 tests in 6 files:

| File | Tests | Covers |
|---|---|---|
| `s8autopilot.test.js` | 12 | category suggestions only when your history agrees (two or more, three in four), charges linked to subscriptions, trip spending, duplicate pairs and "not a duplicate", proposals with reasons, planRun applies each op once ever and only for trusted detectors, logOps/undoPatches keep and restore previous values (a later change of yours is kept), the `autolog` kind and its settings, `dupOf` leaves spending and cash flow, what lands while you're away |
| `s8calendar.test.js` | 6 | fitted hours (around the first and last item, at least the working day, at least eight hours), category suggestions with reasons, usual times, Specular marks and scope, Google colours mapped read-only, calendar settings cleaning |
| `s8wealth.test.js` | 9 | milestone tracks (yours or quarters, ticked ones, above-target ones left out), unknown balance isn't zero, pace from the last 90 days (future and older contributions ignored), no pace means no date, the what-if arithmetic |
| `s8security.test.js` | 9 | Autopilot's field and id limits, trust limited to three detectors, no sending/paying/booking acts, no network calls in the new modules, automation history backed up and private, settings cleaning, Google colours never written back, editors never pre-fill amounts, no Autopilot on sample data |
| `s8layout.test.js` | 2 | every desktop width on an editor dialog has a full-width phone override; the calendar header wraps on phones |
| `s8migration.test.js` | 4 | Sprint 07 settings load with defaults and keep every choice, cleaning is stable, a pre-Sprint 08 backup restores (and forward again), Sprint 08 data survives backup, restore and export/import (real server, scratch stores) |

## Browser checks (Playwright, Chromium, sample/explore data, 1440 and 390)
- **Motion:**
  - page cross-fade between pages only;
  - dialog exit, reopening mid-exit, Escape;
  - phone swipe-to-dismiss with spring-back below the threshold;
  - FLIP row movement when a task is completed;
  - the toast check on "Task added";
  - reduced motion turns them off.
- **Editors:**
  - all 23 generic editors open with no console errors;
  - task flow: date chips and priority save and persist;
  - merchant autofill fills category and account, never the amount;
  - habit fields appear with the answer;
  - the rewards editor keeps older balances;
  - the rule action opens the Rules editor.
- **Autopilot:**
  - review → apply → history → Undo;
  - Action Center items;
  - "while you're away" for the sample trip;
  - trusted runner on a throwaway server with invented data: it categorised with `catBy: history`, logged the change, Undo restored it on the server, and nothing was re-applied after a reload.
- **Command centre:** 1440 dark and light, and 390, with no console errors or horizontal overflow. The Needs-you badge matches the rail.
- **Calendar:**
  - fitted hours (6–23) and Full day (0–24);
  - saving a template;
  - Plan tray drag to a visible slot ("Scheduled … at 9 AM", visible on the grid);
  - suggestion "Looks like Meetings (the word 'sync')" and applying it;
  - "Usually 7 AM" for Exercise;
  - Specular badge and view;
  - phone swipe Friday → Saturday;
  - phone tap-to-place.
- **Wealth:** savings milestones at 1440 dark and light and at 390; the what-if updates with the slider (Jul 2027 → Apr 2027 at +1,500 a month) with no console errors and no overflow.
- **Settings:** the Ash HQ index row jumps to its section, and the privacy groups read "Outside calendars" and "Documents".
- **Phone pass** (touch targets and input sizes on the Sprint 08 screens):
  - editors: no targets under 32px, 16px inputs, no overflow;
  - small round controls have about 40px hit areas;
  - fixed: editor sheets were 358px wide on a 390px phone (now full width at 390 and 768, centred at 1024);
  - fixed: the calendar arrows were squeezed to 16px, and Full day and Plan were off-screen on phones (the header wraps now; every header button fits from 360 to 1280 wide);
  - improved: command-centre link hit areas on touch.

## Not tested
- Real external accounts (Google, SimpleFIN, Anthropic): stand-ins only. Autopilot has never run on the owner's real records.
- Safari and Firefox (Chromium only); a real phone (emulated viewports only).
- A full screen-reader walkthrough.

---

# Earlier: Sprint 07

All results below are from this environment on invented data. No real Google, bank, broker, Venmo or Anthropic account was connected, and no production data was touched.

## Automated tests (`npm test`, node:test)

| Run | Result |
|---|---|
| `npm test` | **622 passed, 0 failed** (72 files) |
| `ASH_TEST_SEAL_RECORDS=1 npm test` (every write encrypted at rest) | **615 passed, 0 failed, 7 skipped** (the 7 check plaintext storage and don't apply when everything is sealed) |

Sprint 07 added 74 tests in 9 files (the node runner counts 622 in total):

| File | Tests | Covers |
|---|---|---|
| `s7money.test.js` | 15 | minor units, conversion bases (same, documented, estimated, actual, missing), allocation to the cent, splits, ledgers, trip money without double counting, recurring equivalents, price changes, level payments, schedules (amortizing, interest-only, zero, extra and lump payments, never-paid-off), loan ledgers by method with rate changes, fees and write-offs, payment states, Modified Dietz returns, goal overlap and ETA, splits in another currency (worked out in that currency, then converted) |
| `s7links.test.js` | 9 | references and back-links, provenance, server-written history that a client can't forge, duplicates with normalised references, bank match scoring, delete plans (money never pre-ticked), unlinking, Recently deleted restore once, kind names not colliding with Health's lists, new kinds in backups |
| `s7travel.test.js` | 14 | zone conversion across daylight saving, leg times and connections, trip length and state, itinerary (days, ideas, outside), conflicts, packing and preparation progress, automatic checks, deadlines (met prep skipped, overdue marked), trip costs, statistics, kits, migration with stable ids, booking detection from emails (flights with legs, stays, changes and cancellations, confirmation codes) |
| `s7share.test.js` | 4 | only ticked parts, server re-check and escaping, `.ics` and text, links: recent sign-in and confirmation, public page policy, 404/410, revoke, not in backups |
| `s7wealth.test.js` | 11 | subscriptions and candidates, financial calendar, cards, loans, people balances, net worth with ownership and stale/missing, tax year and CSV, observations with basis, contributions vs growth, reconcile |
| `s7calendar.test.js` | 10 | category colours and icons, colour by calendar, naming rules, scope, all-day tidying, day summary, allocation and gaps, bookings in local time, money dates and bookings as layers, calendar settings cleaning, briefing sections |
| `s7ask.test.js` | 1 | Ask Ash's Travel and Money tools only when allowed; no booking codes, seats, notes, account digits or passport checks sent; no money-moving tools |
| `s7security.test.js` | 4 | new kinds backed up and privacy-grouped, share links not backed up, Recently deleted sealed at rest and restorable once, no money-moving routes, settings cleaning |
| `s7scenarios.test.js` | 6 | A, B and C twice: a compact version, and one following the brief's numbered steps (A: two travellers, round-trip flight from its email, stay, car from its email with no duplicate on re-import, itinerary, splits, a matched charge, a partial repayment, packing and preparation done, a filtered share, completion, a summary where every cost is counted once; B: bank CSV import, subscriptions and a price rise, transfer and card-payment matching, a loan with a short repayment, a Venmo shared expense and reimbursement, contributions vs growth, a savings goal, observations; C: an emailed booking through the trip, preparation, money, calendar, a matched charge, a reimbursement and a person's balance) |

Older tests updated: `hqtime` (the Meetings category now has its own default colour) and `hqprivacy` (the Ask Ash monthly-limit test used the UTC month; it now uses the owner's day like the server, which only mattered in the first hours of a month).

## Browser checks (Playwright, Chromium)
- `npm run smoke`: every page at 1440, 1280, 390, 360 and 430 wide, dark and light: **all pages passed**. Also passed in `--connected` (synthetic Google and bank accounts) and `--large` (a large data set) modes.
- Interaction runs (explore mode, nothing saved), at 1440 and 390:
  - calendar: card → Edit → 30-minute duration → arrow keys on the time strip moved 10:00 → 10:30 (end 11:00) → weekly repeat previewed ("Weekly on Thu") → saved; a new event created from the editor (title, category tile, date chip, 2 PM preset, 45-minute preset) appeared on the calendar; deleted with Undo;
  - the generic "new" action opens the purpose-built editor for trips, reservations, bills, loans, expenses, payments and places;
  - every Sprint 07 page at 1440 and 390 with no console errors and no horizontal overflow (Travel: dashboard, trips, all trip tabs, sharing, destinations, money, templates, wallet, history; Wealth: overview, subscriptions, bills, loans and a loan page, calculator, shared, net worth, tax, reports, reconcile, purchases, investments, savings; Calendar: day, 3 days, week, month, agenda; Overview widgets).
- Bugs found by the scenario tests and fixed: a split with fixed amounts in another currency (say €20 and €30 of a €50 bill) was applied to the already-converted total, so people balances skipped it and trip money mixed currencies. Shares are now worked out in the cost's own currency and then converted (`sharesIn`).
- Bugs found and fixed by the browser runs (selection):
  - an `<aside>` in page content was hidden on phones (the day summary, three editor previews and the journal side column);
  - category bars on Wealth pages had no colour;
  - subscription candidates listed regular shopping as prominently as real subscriptions;
  - the Travel widget listed a stay before the flight on the same day;
  - "worth knowing" notes showed raw numbers and ISO dates;
  - the Ask Ash trips tool read the pre-Sprint 07 booking list.

## Not tested
- Real external accounts (Google, SimpleFIN, Venmo exports from a real account, Anthropic): stand-ins only.
- Safari and Firefox (Chromium only); a real phone (emulated iPhone-sized viewports only).
- A full screen-reader walkthrough.
