# Automation in Ash HQ (Autopilot)

> **Sprint 09 update (read this first).** Autopilot now runs **on the server** (`server/jobs.mjs`, `server/autopilotsvc.mjs`): on a schedule and after syncs, with no browser open. Sprint 08's in-tab runner is gone. How the engine works (leases, retries, recovery, pause, simulate, dry run, atomic history, Undo) is in [`BACKGROUND_AUTOMATION.md`](BACKGROUND_AUTOMATION.md). What changed for the checks:
>
> - **Four levels per check:** Off, Observe (shown only), Propose (you approve each change) and Auto (applied by itself). Auto is possible only for `categorize`, `subcharge` and `tripexp`. Turning one to Auto needs a recent sign-in and a confirmation. Sprint 08's "trusted" switches read as Auto.
> - **Nine departments:** Health, Time, Wealth, Travel, Lifestyle, Goals, Inbox, Relationships and Personal admin. Each check says what it reads (its source) and what it can't know (its limitations).
> - **`SAFE_FIELDS`** also allows `kind` (only `transfer` or `payment`) and `toAccountId`, so a transfer between your accounts can be marked as one. Nothing else was widened.
> - A big run is split into several history entries, all in one write, so every change can be undone (it used to be cut short at 300 field changes).
>
> | Check | Department | What it finds | Auto? | Starts at |
> |---|---|---|---|---|
> | `categorize` | Wealth | Categorise transactions you've categorised before | Possible | Propose |
> | `subcharge` | Wealth | Link charges to the subscriptions and bills they pay | Possible | Propose |
> | `tripexp` | Travel | Link spending during a trip to that trip | Possible | Propose |
> | `dupes` | Wealth | Possible duplicate transactions | No | Propose |
> | `newsub` | Wealth | Charges that look like a new subscription | No | Propose |
> | `renewal` | Wealth | Free trials ending | No | Propose |
> | `loanpay` | Wealth | Loan payments due or late | No | Propose |
> | `transfers` | Wealth | Transfers and card payments between your accounts | No | Propose |
> | `loanmatch` | Wealth | Payments that look like a loan repayment | No | Propose |
> | `pricechange` | Wealth | Subscription price rises (recorded price history only) | No | Observe |
> | `unusual` | Wealth | Unusual spending against your own recent months | No | Observe |
> | `refundmatch` | Wealth | Refunds that match a purchase | No | Observe |
> | `reimburse` | Relationships | Money people owe you | No | Propose |
> | `birthdays` | Relationships | Birthdays and anniversaries coming up | No | Observe |
> | `prep` | Travel | Trip preparation due soon | No | Propose |
> | `away` | Travel | Things that land while you're away | No | Propose |
> | `checkin` | Travel | Flight check-in (when its opening time is recorded) | No | Observe |
> | `traveldocs` | Travel | Travel documents expiring | No | Observe |
> | `bookings` | Inbox | Bookings found in your email (Travel category, proposals only) | No | Propose |
> | `healthsync` | Health | Apple Health stopped sending | No | Observe |
> | `unscheduled` | Time | Tasks due this week with no time set aside | No | Observe |
> | `supplies` | Lifestyle | Household supplies to buy | No | Observe |
> | `goalpace` | Goals | Goals behind their pace | No | Observe |
> | `warranty` | Personal admin | Warranties ending | No | Observe |
>
> The sections below are Sprint 08's and still describe the limits and the original checks accurately, except where they mention the in-tab runner.


Sprint 08 added Autopilot: an engine that looks across departments, proposes what to do next, and (only where you allow it) organises your own records for you. It sits next to two older pieces:

| Piece | What it does | Where |
|---|---|---|
| **Autopilot** (Sprint 08) | Finds things worth doing across Wealth, Travel and Time. Proposes them with a reason; applies small organising changes you approve or trust; logs each change with Undo. | `#/autopilot`, proposals also in the Action Center. Logic in `js/hq/autopilot.js` (pure, tested); page in `js/hq/autopilotview.js` |
| **Rules** (Sprint 03) | "When an email / transaction matches X, do Y" rules you write yourself, with a log. | `#/rules`, `js/hq/rulesview.js` |
| **Automation Center** (Sprint 02) | What's connected and running: syncs, feeds, backups, notifications. | `#/automation` |

## What Autopilot will never do
These limits are enforced in the engine (`autopilot.js`), not just hidden in the page, and are tested in `test/s8autopilot.test.js` and `test/s8security.test.js`:

- It never sends an email or message, invites anyone, or changes an outside calendar.
- It never moves money, pays, buys, cancels a subscription, or books travel. Those stay buttons you press yourself, usually on the outside service's own page.
- It never changes an amount or a date, and it never creates or deletes a record. A change (an "op") may only set these fields of a **transaction**: `category`, `catBy`, `billId` (the subscription or bill it pays), `tripId` (the trip it belongs to) and `dupOf` (marking a duplicate). Any other kind or field makes the engine refuse the whole op (`SAFE_FIELDS`, `safeOps`). Record ids must be well formed.
- It never guesses. A category is suggested only when your own history agrees: at least two earlier transactions from the same merchant, three in four of them with that category. A category you set yourself is never overwritten (Autopilot marks its own as `catBy: "history"` and only fills empty ones).
- It never applies the same change twice. Every op has a key (`opKey`). Once applied, even if you undo it, it's never re-applied automatically.
- It never runs on sample or explore data (`real()` in `autopilotview.js`).
- It makes no network requests of its own (a test reads its source to check).

## Detectors

| Detector | Dept | Finds | Can it run on its own? |
|---|---|---|---|
| `categorize` | Wealth | Uncategorised transactions from merchants you've categorised before (the rule above) | Yes, if you trust it |
| `subcharge` | Wealth | Unlinked charges whose name matches a subscription or bill closely and whose amount is within 20% | Yes, if you trust it |
| `tripexp` | Travel | Transactions dated during a trip and charged in the trip's currency (different from yours) or categorised as travel | Yes, if you trust it |
| `dupes` | Wealth | Pairs with the same account, amount, merchant and date. You choose "duplicate" or "not a duplicate" in a sheet; a duplicate stops counting in spending (`dupOf`) and nothing is deleted | No |
| `newsub` | Wealth | Merchants charging the same amount on a regular schedule that aren't tracked yet | No |
| `renewal` | Wealth | Free trials ending within a week (bills coming due are already in the Action Center) | No |
| `loanpay` | Wealth | Loan payments due within a week, and ones that look late from the terms and payments you recorded | No |
| `reimburse` | Wealth | Balances people owe you from shared costs and repayments (calculated). Nothing is sent; record the repayment when it arrives | No |
| `prep` | Travel | Trip preparation steps due within a week | No |
| `bookings` | Travel | Booking confirmations the Inbox recognised that aren't on a trip yet | No |
| `away` | Travel (cross-department) | For a trip starting within a month: bills without autopay, open tasks and one-off appointments that fall during it. Repeating events, the trip's own tasks and plans that mention the destination are left out | No |

Each proposal has a title, a **why** (its basis in plain words, such as "From your own earlier choices: Cafe Nove → Eating out (3 of 3)"), one obvious next step, and **Not now** (hides it for a week). Proposals also appear in the Action Center under "Autopilot suggestions" (keys `ap:…`), so the Action Center now covers Travel and Wealth.

## Reviewing, trusting and undoing
- **Review**: a proposal that carries ops shows "Review N changes". The sheet lists each change with a checkbox; only the ticked ones are applied.
- **Trust**: on `#/autopilot` each trustable detector has a switch, and the review sheet offers "Do this by itself from now on" (stored in `hq.autopilot.trust`; `cleanHQ` keeps only the three trustable keys). With trust on, after the page draws real data (at most once a minute) Autopilot applies new ops from that detector and shows "Autopilot made N changes you allowed" with a Review link.
- **History and Undo**: every applied change, automatic or reviewed, is saved as an `autolog` record holding each field's previous and new value. **Undo** puts the previous values back, but only where the field still holds what Autopilot set (a change you made since is kept). Automation history is in the finance privacy group: it's backed up, exported, kept out of off-site copies unless you allow finance, and encrypted at rest when record encryption is on.

## Other Sprint 08 automation that saves typing
- Editors remember your last choice for some fields (account, category) on this device, and never amounts (`NEVER_REMEMBER` in `forms.js`).
- Choosing a merchant you've used fills its usual category and account, never the amount.
- The calendar suggests a category from an event's words and shows when you usually do that kind of thing. Templates make a repeat event in one tap.
- Savings goals calculate a pace from the last 90 days of contributions, and Planning shows what an extra amount a month would change. These are labelled calculated.

## Adding a detector
1. Add an entry to `DETECTORS` (label, dept, icon, `trustable`, and `does`: one plain sentence saying exactly what it does).
2. Add its logic to `proposals()` as a pure function of the lists it reads. Give each proposal a stable `key` (so Not now and the Action Center can remember it), a `why`, and either a `primary` link or act, or `ops` limited to `SAFE_FIELDS`.
3. Make it trustable only if its ops are reversible organising changes. Extending `SAFE_FIELDS` is a security decision: update `test/s8security.test.js` and this document.
4. Add tests to `test/s8autopilot.test.js`.
