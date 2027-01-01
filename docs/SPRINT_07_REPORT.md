# Sprint 07 report: Travel and Wealth transformation, with the interaction and calendar addendum

## Summary
- **Travel** is a department of its own. Each trip has a workspace with 10 tabs: overview, reservations, itinerary, money, packing, preparation, places, documents, travellers and memories. It also has booking detection from email (proposals only), selective sharing and Travel Mode.
- **Wealth** is now a full money system: subscriptions, bills and a financial calendar, credit cards, loans with a calculator, shared expenses with Venmo CSV import, net worth with ownership shares, tax records, reports, reconciliation, and investment contributions vs growth.
- **Shared foundations:**
  - a money engine in integer minor units that never invents a rate;
  - record linking, with provenance, server-written change history and a sealed Recently deleted;
  - an interaction kit that keeps exact entry everywhere.
- **Addendum:**
  - the calendar was redesigned (category colours and icons, scope, layers, density, all-day grouping, day and week summaries);
  - the event form was replaced by an interactive editor and a read-only event card;
  - purpose-built editors now open from anywhere for Travel and Wealth records.

Everything was built and tested on invented data. No real account, institution, booking or email was connected, and no production data was touched.

## Verification
- `npm test`: **622 passed**.
- `ASH_TEST_SEAL_RECORDS=1 npm test`: **615 passed, 7 skipped** (not applicable when sealed).
- `npm run smoke` passed in standard, connected and large modes. See `TEST_REPORT.md`.
- Security regression: `SECURITY_REGRESSION_REPORT.md`. This is a self-review with tests, not an independent audit.
- Each verified checkpoint was committed and pushed to `claude/trusting-bardeen-kysq1o`, which Railway deploys.

## Milestone status

Legend: **Done**; **Partial** (what's missing is stated); **Blocked externally** (needs the owner or an outside service).

| # | Milestone | Status | Notes |
|---|---|---|---|
| 1 | Audit and interconnected records | Done | `links.js`, `prov`, server-written `hist`, back-links, delete plans, Recently deleted (`RECORD_LINKING.md`). |
| 2 | Shared financial engine | Done | `money.js` (`FINANCIAL_CALCULATIONS.md`). |
| 3 | Travel department | Done | Own accent, shortcut V, pages, migration of old trips. |
| 4 | Trip workspaces | Done | Tab registry, overview with countdown, progress and costs. |
| 5 | Reservations | Done | 14 types, multi-leg segments with zones, payment states, split, duplicate warning. |
| 6 | Itinerary and scheduling | Done | Drag and a Move menu between days; home time; calendar preview creates Ash HQ events only. |
| 7 | Maps and destinations | Partial by design | Places, destinations and "Open in maps" links; no map tiles, coordinates, distances or travel times are fetched or invented. |
| 8 | Trip expenses dashboard | Done | Estimated vs actual, categories, per day, shares, balances, bank matches. |
| 9 | Travellers, splitting, reimbursements | Done | Equal, percent, fixed and payer splits to the cent; repayments; foreign-currency splits (fixed during the scenario tests). |
| 10 | Packing | Done | Groups, per person, quantities, templates, per-day items, paste, suggestions. |
| 11 | Preparation, deadlines, Travel Mode | Done | Automatic checks, overdue marking, deadlines, Travel Mode on the Overview. |
| 12 | Booking detection | Done (proposals only) | Flights with legs, stays, trains, buses, cars, tables, tickets, changes and cancellations; nothing changes until you choose. Works on synced emails only. |
| 13 | Wallet and sharing | Done | Wallet page; share as `.ics`, text, print or an expiring, revocable link (recent sign-in and confirmation). |
| 14 | Memories and history | Done | Highlights, reflection, final money summary, travel history and statistics. |
| 15 | Financial operating system | Done | New Wealth menu (15 pages). |
| 16 | Accounts and transactions | Done | Card and asset fields, link chips, tags, search across months, original amounts kept. |
| 17 | Import and synchronisation | Partial | Existing bank/broker CSV import and the read-only SimpleFIN connector; Venmo CSV import added. No new live connectors (constraint: none connected during development). |
| 18 | Subscriptions | Done | Equivalents, price history, trials, what-if, overlaps, candidates (steady amounts only). |
| 19 | Budgets, bills, cash flow | Done | Financial calendar with card, loan, trial and expected-income dates; budgets and cash flow kept. |
| 20 | Loan tracker | Done | Lent and borrowed, four interest methods, rate changes, events, late shortfalls, projected schedule, calculator. |
| 21 | Shared expenses and P2P | Done (Venmo CSV) | People balances, feed, bank matches, Venmo import. Zelle, PayPal and Cash App are recorded by hand or matched from bank transactions (no import formats added). |
| 22 | Credit cards | Done | Utilisation, due dates, statements, interest and fees, rewards. |
| 23 | Investment portfolio | Partial | Contributions vs growth (Modified Dietz) added to the existing portfolio. No live prices or returns (constraint). |
| 24 | Assets, liabilities, net worth | Done | Ownership shares, lent money toggle, stale and missing listed, estimated marked. |
| 25 | Savings goals | Partial | Goal overlap ("same money, several goals") and ETA; goal milestones are stored but not yet shown visually. |
| 26 | Purchases, rewards, refunds, reconciliation | Done | Reconcile page; refunds and disputes in progress; wishlist; rewards valued only with your own value per point. |
| 27 | Tax and documents | Done | Tax records by year, tagged transactions, CSV export; no tax determinations. |
| 28 | Financial planning and intelligence | Partial | Observations with their basis, reports, subscription what-if and the loan calculator; the existing Planning (scenarios) page wasn't extended. |
| 29 | Cross-department automation | Partial | Calendar layers, briefings, widgets, Ask Ash and record links connect the departments; no new automation-rule triggers for Travel or Wealth events. |
| 30 | Advanced visual design | Done | New pages follow the design system in both themes; motion through the tokens. |
| 31 | Dashboard, briefings, Action Center | Partial | Six new widgets and two briefing sections; the Action Center wasn't extended with Travel or Wealth items. |
| 32 | Ask Ash | Done | Trips, subscriptions and money overview tools inside the existing permissions; sensitive fields excluded (`s7ask`). |
| 33 | Migration and integrity | Done | Old trip bookings move to records with stable ids on first open; nothing removed; new kinds in backups and exports. |
| 34 | Security and privacy regression | Done | `SECURITY_REGRESSION_REPORT.md`; three issues fixed during the review. |
| 35 | Comprehensive testing | Done | 74 new tests including the three scenarios; smoke in three modes; browser interaction runs. |
| 36–37 | Checkpoints and deployment | Done | Six checkpoints, each tested, documented and pushed; no credentials or keys changed. |
| 38 | Deliverables | Done | This archive. |
| 39 | Global interaction system | Done | `ix.js` kit (`INTERACTION_DESIGN.md`). |
| 40 | Generic form dependence | Partial | Travel, Wealth and calendar editors are purpose-built and open from anywhere; older kinds (tasks, habits, goals, journal-adjacent records and others) still use the generic form (listed in `INTERACTION_DESIGN.md`). |
| 41 | Calendar visual redesign | Done | Category colours and icons, richer events, status words, month and agenda redesign, now label. |
| 42 | Calendar density and layers | Done | Compact/comfortable/spacious, all-day limits, grouping and folding, layers, scope, working-hours shading, weekends, Now button. |
| 43 | Event editor | Done | Title → category → date → start → duration; time strip; repeat builder; read-only card first; Google flows unchanged. |
| 44 | Intelligent time planning | Partial | Free-slot suggestions, recent event types, overlaps, working hours, trip awareness, day and week summaries, free time in the agenda (plus the existing Find a time and plain-words entry). No saved event templates beyond "Use again". |
| 45 | Interaction system in Travel and Wealth | Done | Every new Travel and Wealth editor uses the kit. |
| 46 | Application-wide interaction review | Partial | Checked at 1440 and 390 in both themes for the new and redesigned pages; older departments weren't re-reviewed. |

## Blocked externally / owner decisions
- Connecting real accounts (Gmail, Google Calendar, SimpleFIN, Anthropic) remains the owner's step (`OWNER_SETUP.md`).
- Venmo statements must be downloaded by the owner.
- Whether to allow Trips and Money for Ask Ash, and whether to include Travel and Finance in off-site copies, are the owner's choices.

## Notable fixes during the sprint
- An `<aside>` in page content was hidden on phones by the sidebar's styles (day summary, three editor previews, the journal side column).
- Foreign-currency fixed splits were applied to converted totals.
- The Ask Ash trips tool read the pre-Sprint 07 booking list.
- Category bars on Wealth pages had no colour.
- The Ask Ash monthly-limit test depended on UTC's month.
- Found while taking the review screenshots: editing a planned trip expense showed an empty amount (its estimate sat in the collapsed section) and a split of nothing. The big amount is now the estimate while an expense is planned, and the actual cost once it's paid or due; the estimate is kept alongside. Compact tiles (expense category, loan kind, trip purpose, place kind) clipped long labels; they're wider now, two to a row on phones. The event editor's category tiles cut off longer names (Operational work, Relationships, Entertainment); they're four across on desktop and two on phones, with the full name as a tooltip for any custom name that still doesn't fit.

## Where to look
`TRAVEL_ARCHITECTURE.md`, `WEALTH_ARCHITECTURE.md`, `FINANCIAL_CALCULATIONS.md`, `RECORD_LINKING.md`, `INTERACTION_DESIGN.md`, `SECURITY_REGRESSION_REPORT.md`, `TEST_REPORT.md`, `OWNER_SETUP.md` (the Sprint 07 section lists what to do, in order).
