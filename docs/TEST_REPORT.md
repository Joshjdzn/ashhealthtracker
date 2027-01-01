# Test report: Sprint 07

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
