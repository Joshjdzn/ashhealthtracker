# Wealth architecture (Sprint 07)

Wealth tracks, explains and organises money that is already recorded. It never moves money, trades, pays, books or cancels anything, and it doesn't connect institutions on its own (the SimpleFIN connector from Sprint 03/04 stays read-only and owner-activated).

## Menu

Overview · Accounts · Transactions · Budgets · Investments · Subscriptions · Bills & payments · Loans & debt · Shared expenses · Savings goals · Assets & liabilities · Tax records · Planning · Reports · Reconcile. (Cash flow stays reachable from the Overview; it's hidden from the menu.)

## Records

| Kind | Notes |
|---|---|
| `account` | Checking, savings, cash, investment, retirement, credit, loan, asset, liability. Cards carry limit, APR, due day, minimum, autopay, annual fee and month, rewards programme and statements. Assets carry an ownership share and whether the value is estimated. Balances are dated facts. |
| `txn` | Positive in, negative out. Kind: expense, income, transfer, refund, reimbursement, payment (card payments and transfers never count as spending). Links to a trip, bill, loan or purchase; tags; personal/business scope; the original amount and currency as imported; `dupOf` marks a copy that's kept but not counted. |
| `bill` | Bills and subscriptions: amount, currency, recurrence, status (active, trial, paused, cancelled, expired), trial end, renewal, terms, usage, cancellation link and method, price history, scope, instalment plans. |
| `loan` (new) | Lent or borrowed: principal, rate (with dated rate changes), type (personal, informal, family, vehicle, student, mortgage, business, other), method (zero interest, simple daily interest, monthly interest, amortizing), payment, payments per year, number of payments, first due date, events (payments, fees, write-offs, advances, corrections with a note), linked account. |
| `expense`, `peer` (new) | Shared costs with a split, and payments between people (direction, platform, purpose, status, link to a bank transaction). |
| `loyalty` (new) | Points and miles balances over time, valued only if the owner gives a value per point (with its source). |
| `fgoal`, `purchase`, `doc` | Extended: goal accounts and allocations, milestones; purchases gain wishlist, refund state and amount, disputes and a transaction link; documents gain tax year, trip, loan and reservation links. |

HQ settings (`hq.wealth`): currency, categories, budgets, exchange rates (`fx`, each with a date and source), rules, mappings, imports, dismissed suggestions, expected income (`expected`: shown as expected, never as received), scenarios.

## Modules

- `js/hq/money.js`: the engine (see `FINANCIAL_CALCULATIONS.md`).
- `js/hq/wealth2.js` (pure, tested in `s7wealth` and `s7scenarios`): subscriptions view (monthly and yearly equivalents, price history, what-if, overlaps, candidates from repeated charges), the financial calendar, card view and utilisation, loan view (ledger, remaining schedule, payoff, late payments), balances with people, net worth with ownership, tax year and CSV, rewards, observations (each with its basis), contributions vs growth, reconcile.
- `js/hq/wealthplus.js`: Subscriptions, Bills & payments (financial calendar, cards, rewards, expected income), Assets & liabilities, Tax records, Reports, Reconcile, the Overview tiles, and the Subscriptions, Net worth, Shared & owed, Loans and Money widgets.
- `js/hq/loansview.js`: Loans, a loan's page (balance chart recorded vs projected, events, remaining schedule), recording a payment, the loan editor and the calculator.
- `js/hq/sharedview.js`: Shared expenses (people balances, feed, bank matches), a person's page, and Venmo CSV import with a preview (duplicates skipped, import batch recorded).
- Existing: `wealthview.js` (Overview, Accounts, Transactions with link chips, tags and search across months, Budgets, Savings goals, Planning), `portfolioview.js` (Investments, now with contributions vs growth), `cashflowview.js`, `docsview.js` (Purchases with refunds, disputes and the wishlist).

## Across the app

- Calendar: money dates are a layer (card payments, loan payments in and out, trial ends, expected income); bills keep their own layer.
- Briefings: `moneyDatesSection` (only when something money-dated is recorded; expected money is tagged expected).
- Ask Ash (when Money is allowed): monthly totals, subscriptions, the next 30 days of money dates, loan balances, balances with people. Never account numbers or connection details; no tool can move money or cancel anything (`s7ask`, `s6content`).
- Off-site copies leave out `finance` records and money settings unless the owner allows them (`s7security`).

## Honest limits

- No live prices, returns, rates or balances are fetched or invented. Exchange rates are the owner's, with a date; a missing rate leaves a cost out and says so.
- No tax determinations: Tax records organises documents and tagged transactions for the owner or their accountant; it doesn't decide deductibility or prepare returns. Business accounting stays in Specular HQ.
- Subscription "candidates" are suggestions from repeated charges; steady amounts only, and nothing is added until the owner says so.
- Points aren't cash unless the owner gives a value per point.
