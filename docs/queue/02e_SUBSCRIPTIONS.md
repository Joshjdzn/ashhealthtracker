<!-- The owner's brief, saved verbatim from the conversation. Real people's names are replaced with invented ones (Sam, Alex, Jordan); nothing else is changed. -->

ADDITIONAL SPRINT REQUIREMENT — INTELLIGENT SUBSCRIPTIONS & RECURRING EXPENSES
Include this alongside the Loans & Receivables overhaul in the current development sprint.
1. Automatic Subscription Discovery
Comprehensively overhaul the existing subscriptions functionality within Wealth.
Automatically analyze historical and newly imported financial transactions from all available sources, including:

* Chase CSV imports.
* SimpleFIN-connected accounts.
* Credit card statements.
* Bank statements.
* Venmo imports.
* Other supported financial accounts.
* Authorized Gmail receipts and billing notifications.

Do not require me to manually create subscriptions that can reasonably be detected from financial history.
Run an initial historical analysis and incrementally analyze subsequent imports and account synchronization.
2. Recurring Payment Detection Engine
Develop a deterministic detection engine that evaluates:

* Merchant identity.
* Transaction descriptions.
* Transaction amounts.
* Billing frequency.
* Historical transaction dates.
* Payment accounts.
* Merchant aliases.
* Repeated transaction patterns.

Detect:

* Weekly subscriptions.
* Biweekly subscriptions.
* Monthly subscriptions.
* Quarterly subscriptions.
* Semiannual subscriptions.
* Annual subscriptions.
* Irregular but recurring expenses.
* Variable recurring bills.
* Installment arrangements.
* Trial-to-paid subscription transitions where evidence exists.

Account for weekends, holidays, different month lengths, taxes, currency conversion, and minor billing date differences.
Do not require identical dates and amounts.
Assign meaningful confidence levels to detected patterns and explain what evidence supports each detection.
Do not automatically classify every recurring payment as a subscription.
3. Financial Anomaly Detection
Automatically identify and surface:

* Newly detected subscriptions.
* Subscription price increases.
* Unexpected price decreases.
* Potential duplicate subscriptions.
* Unexpected recurring charges.
* Unusual billing frequency.
* Recurring charges across multiple payment accounts.
* Unusually large charges.
* Previously stopped subscriptions that resume.
* Possible unauthorized charges.
* Unexpected changes in merchant descriptions.
* Unusually frequent small payments that accumulate into significant spending.
* Subscription renewals approaching.
* Annual bills that may otherwise be forgotten.
* Possible business expenses being paid personally.

Differentiate confirmed anomalies from suspected anomalies.
Never declare a transaction fraudulent solely because it appears unusual.
Provide explanations and direct access to the underlying transactions.
4. Subscription Review Center
Create an intelligent review queue for detected subscriptions and recurring payments.
For every detection, allow me to:

* Confirm as a subscription.
* Confirm as a recurring bill.
* Mark as a business expense.
* Mark as an installment payment.
* Merge duplicate detections.
* Assign to an existing subscription.
* Correct the category.
* Ignore the detection.
* Identify an unfamiliar charge.
* Mark for cancellation.
* Snooze review.
* Add a reminder.

Learn from my corrections so that repeated false positives are reduced.
Support bulk review and classification.
5. Subscription Management
Maintain a comprehensive record for every confirmed subscription.
Include:

* Service name.
* Merchant.
* Service icon or logo.
* Category.
* Personal or business classification.
* Billing amount.
* Billing frequency.
* Monthly equivalent.
* Annual equivalent.
* Next expected billing date.
* Last payment.
* Payment account.
* Historical charges.
* Historical price changes.
* Renewal information.
* Cancellation information.
* Subscription status.
* Supporting receipts.
* Notes.
* Optional usage information.

Support active, trial, paused, pending cancellation, canceled, expired, and uncertain statuses.
Do not falsely assume a subscription is canceled merely because a payment has not appeared.
6. Cancellation Assistant
Create a streamlined cancellation workflow.
Where reliable information is available, provide:

* Official subscription management links.
* Official cancellation instructions.
* Relevant account information already known to Ash HQ.
* Upcoming renewal dates.
* Potential monthly and annual savings.
* Cancellation confirmation tracking.

Allow me to mark subscriptions for cancellation and manually confirm completed cancellations.
Where a supported authorized cancellation integration exists, require explicit confirmation before executing an external action.
Do not assume all providers support automated cancellation.
Do not cancel subscriptions, dispute transactions, or contact merchants without approval.
Continue monitoring subsequent financial transactions to identify whether a supposedly canceled subscription continues charging.
7. Subscription Intelligence
Create useful recommendations based on recorded information, such as:

* Subscriptions that may overlap in functionality.
* Potential duplicate accounts.
* Expensive recurring services.
* Subscriptions with recent price increases.
* Services that have never been reviewed.
* Potential personal and business expense classification errors.
* Monthly versus annual billing comparisons where verified prices are available.

Distinguish actual usage data from assumptions. Do not claim I am not using a subscription unless supporting usage information exists.
Calculate potential savings without presenting hypothetical savings as money already saved.
8. Visual Dashboard
Build a premium, highly interactive Subscriptions & Recurring Expenses dashboard.
Include:

* Total monthly recurring expenses.
* Total annual recurring expenses.
* Personal subscriptions.
* Business subscriptions.
* Variable recurring bills.
* Upcoming renewals.
* Newly detected subscriptions.
* Price increases.
* Potential duplicate charges.
* Potential savings.
* Confirmed savings from completed cancellations.

Use:

* Merchant icons.
* Interactive subscription cards.
* Animated financial charts.
* Renewal calendars.
* Spending breakdowns.
* Price history charts.
* Monthly and annual view toggles.
* Category filters.
* Interactive review cards.
* One-click classification.
* Responsive mobile interfaces.

Avoid large, traditional manual forms as the default experience.
9. Calendar and Action Center Integration
Automatically surface relevant upcoming obligations:

* Subscription renewals.
* Free trial expiration.
* Large annual payments.
* Upcoming increases when known.
* Pending cancellation deadlines.
* Billing anomalies.

Use appropriate reminder timing.
Do not flood the Action Center with historical detections during the initial import.
10. Ask Ash Integration
Support questions such as:

* What subscriptions am I paying for?
* How much do subscriptions cost me annually?
* Which subscriptions increased in price?
* Am I paying for anything twice?
* Which recurring expenses are business-related?
* What subscriptions renew this week?
* What charges should I review?
* How much would I save if I canceled these three subscriptions?
* Did any canceled subscriptions continue charging?

Use verified transaction records and deterministic calculations for financial totals.
11. Specular HQ Integration
Allow selected business-related subscriptions to be linked to Specular HQ through the existing ecosystem bridge.
Support appropriate business expense categorization without automatically exposing unrelated personal finances.
Avoid duplicate financial counting between the applications.
12. Data Integrity and Automation
Integrate the recurring payment detection engine into existing financial import and synchronization pipelines.
Ensure:

* Historical CSV imports are automatically analyzed.
* New transactions trigger incremental analysis.
* Duplicate imports do not create duplicate subscriptions.
* Bank and credit card transfers are not misidentified as subscriptions.
* Existing user classifications are preserved.
* Recurring payment detections remain explainable.
* Background processing remains efficient.
* All user corrections remain auditable.

Require no additional paid services or mandatory manual configuration.
13. Testing and Release
Include comprehensive automated tests for:

* Identical monthly transactions.
* Variable monthly billing dates.
* Variable recurring amounts.
* Annual subscriptions.
* Merchant description changes.
* Price increases.
* Duplicate imports.
* Duplicate subscriptions.
* False-positive recurring payments.
* Installment arrangements.
* Subscription cancellations.
* Continued charges after cancellation.

Include visual QA and screenshots in the current sprint review archive.
Preserve existing production data, backup infrastructure, security, and deployment procedures.
Implement this as a fully functional addition to the current Wealth overhaul rather than deferring it to another sprint.
