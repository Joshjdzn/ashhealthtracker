# Integration status matrix (Sprint 09)

The same facts appear in the app under **Connections Centre** (`#/connect`, from `js/hq/integrations.js`), where each card also shows the live status on this installation. The levels mean:

- **Implemented**: the code exists and is part of the app.
- **Synthetic-tested**: tests exercise it against an invented stand-in (a fake Google server, invented CSV files, a stand-in Claude client). No real account was used.
- **Live verified**: it has worked with the owner's real account on production. Only the owner can see that (the Connections Centre reads it from the connection's last successful sync). **This sprint verified nothing live**: no real accounts were connected during development.
- **Externally blocked**: the provider offers no official, personal-use API, or needs something only the owner can set up. Ash HQ uses an official route (SimpleFIN, an export file) instead, and never scrapes or asks for a bank password.

| Provider | Route | Implemented | Synthetic-tested | Live verified | Externally blocked / needs | Capabilities | Permissions | Sync | Import alternative |
|---|---|---|---|---|---|---|---|---|---|
| Google Gmail | OAuth (Google) | Yes | Yes: `server/fakegoogle.mjs`, hqconnect and s7 tests | Owner only | Needs a Google OAuth client (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `PUBLIC_URL`) and Connect Google | Read and sort mail into the Inbox; find bookings, orders and deadlines; drafts (sent only when you press Send) | Read mail; compose and send asked for separately; tokens sealed on the server | About every 5 min | — |
| Google Calendar | OAuth (Google) | Yes | Yes: hqcalendar, s7calendar | Owner only | Same OAuth client as Gmail | Show calendars; create and change events after you confirm; invitations; Find a time | Read; editing asked for separately and confirmed per change | About every 10 min | `.ics` subscriptions |
| Apple Health | Upload token (Health Auto Export or an iOS Shortcut) | Yes | Yes: recorded and invented exports (apple, steps, sources tests) | Owner only | An upload token, plus the app or Shortcut on the iPhone | Steps, workouts, active energy, weight; sleep only if switched on (what you log wins) | Only what the phone sends; tokens revocable | When the phone sends (about hourly) | — |
| SimpleFIN Bridge | SimpleFIN protocol (read-only) | Yes | Yes: invented Bridge (hqfinance, hqwealth) | Owner only | The owner's own SimpleFIN subscription and setup token | Balances and transactions from supported banks and cards | Read-only by protocol; access address sealed | About every 4 h | Bank and card CSV |
| Chase | Through SimpleFIN, or CSV | Yes | Yes: invented Chase CSVs | Owner only | Direct API only for approved aggregators | Checking, savings and card transactions; balances | Read-only | With SimpleFIN, about 4 h | Checking and card CSV (recognised automatically) |
| Fidelity | Through SimpleFIN (balances), or CSV | Yes | Yes: invented Fidelity CSVs | Owner only | No public personal API; holdings aren't in SimpleFIN | Balances; holdings and activity from files | Read-only | Files | Positions and history CSV |
| Vanguard | CSV | Yes | Yes: invented Vanguard CSVs | Owner only | No public personal API | Holdings and activity from files | Read-only | Files | Holdings and activity CSV |
| Robinhood | CSV | Yes | Yes: invented Robinhood CSVs | Owner only | No official personal API; SimpleFIN support inconsistent | Activity and holdings from files | Read-only | Files | Activity CSV |
| Coinbase | CSV | Yes (files) | Yes: invented Coinbase CSVs | Owner only | The API needs a developer key the owner creates; a read-only API connector **isn't built** | Transactions and holdings from files | Read-only | Files | Transaction history CSV |
| Venmo | CSV | Yes | Yes: invented statements (s7 shared-expense tests) | Owner only | No public personal API | Payments with people matched to shared costs and repayments | Read-only; never requests or sends money | Files | Statement CSV, previewed, duplicates skipped |
| Anthropic (Ask Ash) | API key | Yes | Yes: stand-in Claude client (hqask, s7ask, s9ask) | Owner only | An Anthropic API key | Ask Ash answers from the categories you allow; optional food-photo reading | Only allowed categories; journals, health logs, credentials and private records never sent; monthly limits | When you ask | — |

## Rules that apply to every integration

- Read-only for money: nothing can pay, transfer, trade or request money.
- Credentials are sealed on the server (vault) and never returned to the page, logs or backups. Connections are revocable, and the Connections Centre shows their status; nothing is ever shown as connected when it isn't.
- Outside addresses you supply (ICS links, SimpleFIN) go through `server/netguard.mjs`: https only, public names only, redirects refused unless allowed.
- Anything sent to an outside service that isn't a read (an email, a calendar change, an invitation) needs your explicit confirmation each time.

## What the owner does to go live

See `OWNER_SETUP.md` → Sprint 09. In short: nothing is required, and everything that worked before keeps working. To add a provider, follow its card's "How to connect" in the Connections Centre.
