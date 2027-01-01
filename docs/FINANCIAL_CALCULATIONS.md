# Financial calculations (Sprint 07)

Every figure Wealth and Travel show is either **recorded** (a fact the owner entered, imported or connected: a balance on a date, a transaction, a payment), **calculated** from recorded facts (labelled calculated), or **estimated** (labelled estimated, with what it's based on). Missing data is never treated as zero: a cost without an amount, a balance without a date, or a currency without a rate is left out and counted as missing.

The engine is `js/hq/money.js` (tested in `test/s7money.test.js`); the Wealth views are `js/hq/wealth2.js` (`test/s7wealth.test.js`, `test/s7scenarios.test.js`).

## Money as integers
All arithmetic is in minor units (cents; zero-decimal currencies such as JPY in whole units) via `toMinor`/`fromMinor`. `toMinor(null)` and `toMinor("")` are `null`, not 0. Rounding happens once, at the minor unit.

## Currency conversion
`convert(amount, from, to, rates)`: rates are stored per currency against the reporting currency, each with a date and a source (`hq.wealth.fx`), for example 1 EUR = 1.0842 USD on 2026-12-01. The result carries its basis:
- `same`: no conversion needed;
- `actual`: what the bank actually charged in your currency (a posted transaction) wins over any rate;
- `documented`: a rate you recorded;
- `estimated`: a rate marked as an estimate;
- `missing`: no rate, so no amount. A rate is never invented.

## Splitting and allocation
- `allocate(totalMinor, weights)`: largest-remainder allocation, so parts always add up to the total to the cent; a leftover cent goes to the first person (the split editor says so).
- `shares(total, currency, split)`: equal, exact amounts, percentages or shares; a split that doesn't add up is rejected with the reason.
- `ledger(expenses, settlements)`: who paid, who owes, net of repayments. Loans are kept apart from shared costs (`peopleBalances` in `wealth2.js`).

## Trip money
`tripMoney` / `tripCosts`: each booking and expense counted once (a booking's cost is its actual, else its estimate, else missing; payments and deposits set its payment state). Totals: all costs, estimated vs actual, my share, paid up front, still outstanding, owed to me and by me, by category, per day (when the trip's length is known). Budget accuracy is shown only when no rate is missing.

## Recurring amounts
`equivalents(amount, freq)`: yearly = amount × periods per year; monthly = yearly ÷ 12 (exact for monthly, quarterly and yearly; weekly and daily figures are marked as calculated equivalents). `nextDate` counts from the anchor each time, so a bill on the 31st stays on the month's last day instead of drifting. `priceChanges` lists increases and decreases from price history.

## Subscriptions
Monthly and yearly totals include active subscriptions and trials (a trial bills unless cancelled, and it's listed separately with its end date). Candidates from bank charges: repeated charges from one merchant at a steady interval; only steady amounts (within 1% of the previous ones) are offered as subscriptions, varying ones are grouped as "probably regular shopping", and "payment plan" wording marks instalments. Nothing is added until the owner confirms.

## Cash flow
Transfers and card payments never count as spending or income (`countsAsFlow`); refunds and reimbursements reduce spending; splits count by category. Cash flow and spending are calculated from recorded transactions only.

## Loans
- Level payment: `payment(P, r, n) = P·i / (1 − (1 + i)^−n)` with `i = r / 100 / periods per year`; 0% is `P / n`.
- `schedule(...)`: a projected schedule for amortizing, interest-only and zero-interest loans. Interest is rounded to the cent each period; the last payment clears the rounding; extra and lump payments are supported; a payment that doesn't cover the interest is reported ("never paid off") instead of looping.
- `loanLedger(loan, events, asOf)`: what actually happened. Interest accrues between recorded events by the loan's method (monthly, or simple daily on a 365 or 360-day year; zero-interest accrues nothing), rate changes apply from their dates, and each payment goes to fees, then interest, then principal unless the payment records its own split. Advances and signed corrections (with a note) adjust the principal; write-offs are recorded separately.
- `loanView` combines the ledger with the remaining schedule from today's balance: payoff date, share repaid, and late payments (a scheduled payment with less recorded than due by its date, shown as a shortfall with the date).
- The calculator (Loans → Calculator) is hypothetical and says so.

## Credit cards
`cardView`: balance from the latest recorded balance, utilisation = owed ÷ limit (only when both are recorded), the latest statement, the next due date from the due day, interest and fees charged in the last year from categorised transactions, payments made. Payments to the card aren't purchases. Missing pieces are listed.

## Net worth
`netWorth2`: assets minus liabilities from the latest recorded balance of each account. Liabilities are always negative, however they were typed. A part-owned asset counts its ownership share. A loan linked to an account is counted once. Money lent can be included or left out (a toggle). Balances older than 45 days are flagged stale; accounts with no balance are listed as missing, not counted as zero; estimated values are marked.

## Investments
`investReturn` (shown on Investments as "what you put in vs what the investments did"): change = end − start balance; net contributions = recorded deposits and transfers in minus withdrawals and transfers out; growth = change − contributions; return % by the Modified Dietz method (contributions weighted by the time they were invested). Reinvested dividends count as growth. It needs two recorded balances; if no deposits or withdrawals are recorded for an account, the change isn't split into contributions and growth (unknown is not zero). Prices aren't looked up.

## Savings goals
`goalEta`: months to target at the planned monthly amount (calculated). `goalOverlap`: goals that count the same account, with what each claims against the balance, so the same money isn't counted twice.

## Payment states
`paymentState(total, payments)`: unpaid, deposit, partial, paid, overpaid or refunded, with what's due (nothing due once refunded).

## Reconciliation
`reconcile` lists, with reasons: uncategorised transactions (90 days), possible duplicates, gaps in account history (balances older than 45 days; everyday accounts with no transactions for 45 days), balances whose change doesn't match the transactions recorded between them (only when there are transactions to compare), unsettled balances between people and pending peer payments, pending refunds and disputes, purchases with no bank transaction (with a suggestion to review), and missing receipts (business expenses and anything over $250 that isn't a tracked bill). It changes nothing; a link is made only when the owner presses Link, with Undo.
