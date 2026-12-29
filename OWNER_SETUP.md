# Ash HQ: owner setup

What each connection needs from you, what it costs, and how far it has really been tested. Nothing below has been connected to a real account during development: every outside service was exercised against a labelled stand-in (a "synthetic" account with invented data). The first real connection will be yours.

## Status of every integration

| Integration | Status | What it needs from you | Cost |
|---|---|---|---|
| Gmail (Ash Inbox): read, sort, search | Implemented but awaiting authorization | A Google Cloud OAuth client, three Railway variables, then "Connect Google" | No charge found for the Gmail API within Google's usage limits; not verified this sprint |
| Gmail: organise (archive, read, star, labels) | Implemented but awaiting authorization | Tick "Organise your email" when connecting | as above |
| Gmail: send what you write here | Implemented but awaiting authorization | Tick "Send email you write here"; every send is a button you press after a review | as above |
| Google Calendar: read, sync | Implemented but awaiting authorization | Tick "See your calendars" | No charge found for the Calendar API within its limits; not verified this sprint |
| Google Calendar: create, edit, invitations, RSVP | Implemented but awaiting authorization | Tick "Change your calendar events"; anything that emails guests is previewed first | as above |
| Synthetic test accounts (mailbox, calendar, bank) | Fully implemented (test data only, labelled everywhere) | Nothing: Connections → "Try it with invented data" | Free |
| SimpleFIN Bridge (bank and broker balances, transactions) | Implemented but awaiting authorization (tested against an invented Bridge only) | A SimpleFIN Bridge account of your own and a setup token | About $1.50 a month or $15 a year according to third-party pages; check bridge.simplefin.org |
| Chase, Fidelity, Vanguard, Robinhood, Coinbase export files | Implemented against test data only | Download each institution's CSV and import it (Wealth → Transactions or Portfolio) | Free |
| Calendar subscriptions (secret iCal addresses) | Fully implemented (Sprint 02); not connected | Paste a calendar's secret address (Time → Calendar → Calendars) | Free |
| Ask Ash (Claude) | Implemented but awaiting authorization (tested with a stand-in client) | An Anthropic API key (Settings → Food lookup or `ANTHROPIC_API_KEY`), then turn it on and tick categories on the Ask Ash page | Pay per use at Anthropic's API prices |
| AI food estimates (Sprint 01) | Implemented but awaiting authorization | The same Anthropic key | Pay per use |
| Document storage | Fully implemented (on your server) | Nothing for ordinary documents; `TOKEN_KEY` before identity documents | Free (your database's storage) |
| Plaid | Not implemented | — | Needs a company application for production access and a compliance review; Investments pricing isn't published |
| Teller | Not implemented | — | Free developer tier (100 live connections) per its site, but needs app registration and client certificates |
| SnapTrade Personal | Not implemented (a candidate for later) | — | Free for personal use, up to 20 brokerage connections, per its site; which of your brokers it supports wasn't verified |
| Coinbase API (read-only key) | Not implemented | — | Free; a "view" key covers accounts and portfolios per Coinbase's docs. The CSV and SimpleFIN cover Coinbase for now |

## Before anything else: TOKEN_KEY

Ash HQ seals every token, access address, secret calendar address and document file with a key. Without `TOKEN_KEY` it derives that key from the session secret, which may itself be stored in the database: a copy of the database would then hold both the lock and the key.

1. On Railway, open the service → Variables → New variable.
2. Name it `TOKEN_KEY`. For the value, use a long random string (for example the output of `openssl rand -base64 48` on a Mac or Linux terminal). Keep a copy in your password manager.
3. Redeploy.

Adding it later is safe: anything sealed before is still read with the old key and re-sealed with `TOKEN_KEY` the next time it's written. Changing or deleting `TOKEN_KEY` once set is not safe: connections would need reconnecting, and stored document files could no longer be opened. Identity documents (passport, licence, ID card) are refused until `TOKEN_KEY` is set.

## Google: Gmail and Calendar

Ash HQ uses your own Google Cloud OAuth client, so no one else's app ever holds access to your mail.

1. Go to console.cloud.google.com and create a project (any name, e.g. "Ash HQ").
2. APIs & Services → Library: enable **Gmail API** and **Google Calendar API**.
3. APIs & Services → OAuth consent screen: choose **External**, fill in the app name and your email, and add yourself as a test user.
4. APIs & Services → Credentials → Create credentials → OAuth client ID → **Web application**. Under "Authorised redirect URIs" add `https://<your Railway domain>/api/connect/google/callback`. Copy the client ID and client secret.
5. On Railway set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` (and `PUBLIC_URL` if your domain isn't Railway's own; Ash HQ otherwise uses `RAILWAY_PUBLIC_DOMAIN`). Redeploy.
6. In Ash HQ: Connections → Connect Google, tick only what you want (start with reading), and continue to Google. Connect each Gmail account the same way; each is listed separately and can be named personal or business.

Things to know (from Google's own help pages, read during this sprint):
- While the consent screen's publishing status is **Testing**, Google expires refresh tokens after 7 days, so you'd reconnect weekly.
- Publishing the app (without Google's verification) avoids that weekly expiry; Google then shows an "unverified app" warning on the consent screen, which you can pass for your own app, and limits unverified apps to 100 users. Gmail's reading and organising scopes are "restricted": formal verification for them involves a security assessment and is meant for apps used by the public, which Ash HQ isn't.
- Disconnecting in Ash HQ revokes the access at Google and deletes the synced copies here. Nothing in your Google account is deleted. You can also remove access at myaccount.google.com → Security → Third-party access.

What Ash HQ does with it: mail syncs every few minutes (the last 90 days first, then only changes), sorted into categories with the reasons shown; it never deletes mail, never sends anything you didn't press Send on, and renders messages in a sandbox without outside images. Calendar events sync both ways: a change you make here goes to Google first and shows only once Google accepted it.

## SimpleFIN Bridge: bank and broker data

SimpleFIN is a read-only protocol: it can't move money. Ash HQ never sees a bank password.

1. Sign up at bridge.simplefin.org and connect your banks there. Check its institution list for Chase, Fidelity, Vanguard, Robinhood and Coinbase before paying: one third-party page lists all five as supported, but this wasn't verified.
2. In the Bridge, create a new app connection and copy its **setup token**.
3. In Ash HQ: Connections → "Connect banks and brokers", paste the token, Connect. The token works once; if Ash HQ says it was already claimed and you didn't use it, disable it at the Bridge (someone else may have it).
4. Ash HQ lists the accounts it can see and imports nothing until you choose, for each, "Add as a new account", one of your existing accounts, or "Don't import", and how far back (today, 30, 60 or 90 days).

Balances are recorded as of the date the bank gives; transactions go through your import rules; ones you edit are never changed by a later sync. Investment accounts come through as balances only (the protocol has no holdings). To remove access, delete the app in your Bridge account; disconnecting in Ash HQ forgets the access and, if you choose, removes what it imported.

## Your institutions' own files

Ash HQ recognises these by their column names and shows a preview before importing. The column layouts come from each institution's documentation or widely published examples, not from your files: if one isn't recognised, the general column picker still imports it, and I'd like to adjust the profile.

| Institution | File | Where (menus move; look for Download or Export) |
|---|---|---|
| Chase | Checking/savings or card activity | chase.com → the account → download icon above the activity → Spreadsheet (CSV). About 1,000 transactions per file |
| Fidelity | Positions; Account history | fidelity.com → Positions → Download (CSV); Activity & Orders → History → Download |
| Vanguard | Holdings and transactions (one file) | vanguard.com → Activity / Transaction history → Download → CSV |
| Robinhood | Account activity report | Account → Reports and statements → Reports → generate (CSV); it can take a while |
| Coinbase | Transaction history | coinbase.com → Profile → Statements/Reports → Transaction history → Generate report → CSV |

Only the last four digits of account numbers are kept. A positions file replaces that account's holdings as of its date; activity lines are imported once. Realized gains are estimated with average cost from the activity you import: your broker's tax documents are the authority.

## Ask Ash

1. Add an Anthropic API key in Settings → Food lookup (or set `ANTHROPIC_API_KEY` on Railway).
2. Open Ask Ash, tick "Let Ash answer questions with Claude", and tick only the categories you want it to see.

It uses Claude Opus 5.5 by default. It never receives journal entries, health logs, document files or anything marked private, and it can only read: anything it suggests is a button you may press. Each answer lists what was sent. Usage is billed by Anthropic per token; see Anthropic's pricing page.

## Documents

Lifestyle → Documents keeps the details of papers you need and, optionally, the file. Files are checked by their contents (PDF, PNG, JPEG, WebP, HEIC only, 15 MB), stripped of photo location data, encrypted, and always downloaded rather than opened in the page. The list of documents is in your backups; the files are in the database's own backups only, so keep the originals. Don't put full ID or account numbers in notes.

## Decisions waiting on you

- Set `TOKEN_KEY` (recommended now).
- Whether to create the Google OAuth client and connect your Gmail accounts and calendar, and with which permissions.
- Whether to pay for SimpleFIN Bridge, or stay with CSV files.
- Whether to add an Anthropic key and turn on Ask Ash, and which categories it may see.
- Whether any private group may go to the off-site link or Google Sheet (Settings → Ash HQ → Off-site copies).

## Sources read during Sprint 03

- Google: support.google.com/cloud/answer/10311615 (Testing status and 7-day refresh tokens); support.google.com/cloud/answer/7454865 and /13463817 (unverified apps, user cap); developers.google.com/identity/protocols/oauth2/production-readiness/restricted-scope-verification.
- SimpleFIN protocol: simplefin.org/protocol.html (read from its source, github.com/simplefin/simplefin.github.com, protocol.md). Pricing and institutions: bankbridge.money/guides/simplefin-pricing and opennetworth.ai/blog/simplefin-personal-finance (third-party).
- Plaid: stockmarketstack.com/tools/plaid-investments (third-party review). Teller: teller.io and docs.rutter.com/platforms/banking/teller. SnapTrade: snaptrade.com/personal and docs.snaptrade.com/docs/personal-vs-commercial. Coinbase: docs.cdp.coinbase.com (Advanced Trade API permissions).
- Exports: fidelity.com/customer-service/faqs-exporting-account-information; robinhood.com/us/en/support/articles/finding-your-reports-and-statements; help.coinbase.com (balances and transactions FAQ); Chase and Vanguard steps from third-party guides (tiller.com, allinvestview.com).
