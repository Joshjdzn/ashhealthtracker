# Ash HQ: Sprint 03 report

"Connected personal operating system": Ash HQ now reads and, where you allow it, acts in your own Gmail, Google Calendar and bank data, with an Action Center, automation rules, documents, purchases, travel, server-side search and an optional AI assistant.

**The honest headline:** every outside service is implemented and tested against labelled stand-ins (a synthetic Google account, an invented SimpleFIN Bridge, a stand-in Claude client). None has been connected to a real account during development, because each needs your authorization, credentials or payment. `OWNER_SETUP.md` says exactly what each needs.

- 451 automated tests pass (49 new this sprint, in 7 new suites); `npm run smoke` passes every page (54) at 1440, 1280 and 390 px in both themes, and again with invented connected accounts (`--connected`).
- Pushed milestone by milestone to `claude/trusting-bardeen-kysq1o` (Railway deploys it).

## What shipped

| # | Milestone | In short |
|---|---|---|
| M1 | Integration architecture | Connections with per-service sync, backoff and status; Google OAuth (PKCE, single-use state bound to your session); tokens sealed with AES-256-GCM; synced data in a separate `ext` store; conflict-safe saves (a stale edit is refused and kept for you); offline queue keyed per record; per-calendar privacy and sealed calendar addresses (Sprint 02 review findings) |
| M2 | Ash Inbox | Several Gmail accounts in one inbox; 14 categories with reasons; "needs a reply" and "waiting on them"; deadlines; your rules (tested before saving); safe rendering; compose, reply, forward with drafts and a review step; bulk actions; keyboard shortcuts |
| M3 | Google Calendar | Two-way sync (sync tokens, repeats, exceptions); changes go to Google first; new events in a Google calendar with guests and a Meet link, previewed before any invitation is sent; RSVP; Find a time (busy / held / free, guests known or unknown); week load; email → event and task without duplicates; meeting preparation time |
| M4 | Connected wealth | Provider research (verified vs unknown in OWNER_SETUP.md); Chase, Fidelity, Vanguard, Robinhood and Coinbase files recognised; holdings and investment activity; Portfolio (allocation, cost-known unrealized gains, estimated realized gains, income, freshness); a read-only SimpleFIN connector that imports nothing until you map each account |
| M5 | Action Center | Everything waiting on you in one list: refused edits, connections needing you, invitations, replies, overlaps, tasks, bills, budgets, stale balances and holdings, expiring documents, closing return windows; snooze and "let go"; Overview's attention list comes from it |
| M6 | Automation rules | WHEN → IF → THEN; dry runs; once per item; never on older items without a previewed, confirmed backfill; no loops; a runaway rule pauses itself; Gmail actions need the rule's tick and the account's permission; templates added switched off |
| M7 | Documents, purchases, travel | Encrypted, validated document files (identity documents need `TOKEN_KEY` and never leave); purchases from order emails with evidence-only status; flights and stays into a trip |
| M8 | Search and Ask Ash | Server-side, paged search over records and email; Ask Ash with per-category permission, read-only tools, untrusted-content handling and a list of what each answer sent |
| M9 | Navigation | Phone tab bar HQ · Inbox · + · Actions · More with badges; rail Action Center and quick links; new shortcuts |
| M10 | Verification | Tests, connected smoke pass, screenshots in both themes, this report, OWNER_SETUP.md, the review archive |

## How the rules were kept

- **No passwords, no faked connections.** Google is OAuth with only the permissions you tick; SimpleFIN is a one-time setup token. Synthetic accounts say "invented data, not a real account" wherever they appear.
- **Credentials never leave the server.** Tokens, access addresses and secret calendar addresses are sealed; responses carry only names, hosts and statuses (tests check responses and storage). Errors from providers are cleaned before display.
- **Nothing consequential happens on its own.** Mail is sent only by your button after a review; invitations only after a preview; Gmail changes by rules only with two permissions; deletes in Google ask whether to tell guests; no rule can send, delete or pay; the AI can only propose.
- **Email is untrusted.** HTML is sanitised to an allow-list, outside images are blocked and counted, messages render in a sandbox with no scripts, attachments always download, MIME headers can't be injected, rules and extractors use plain bounded comparisons (no patterns a sender could make slow). The AI is told tool output is data, and email reaches it marked untrusted.
- **No surprise backfills.** Rules only see new items; SimpleFIN asks how far back; calendar connections read 90 days back.
- **Missing isn't zero.** An unknown cost basis is unknown; a sale without its buys is "unknown", not a gain; a guest whose calendar isn't shared is "unknown", never free; a parcel's status is only what an email said.
- **Privacy groups grew:** outside calendars and documents are groups of their own; a calendar or event private at Google stays private; per-calendar privacy; identity documents never go off-site.
- **Health is untouched.** Its routes, auth, ingest and backup formats are unchanged; the only Health-side change is the tab bar layout.

## Verification

- `npm test`: 451 passing. New suites: `hqconnect` (vault, OAuth, sync, sanitiser, conflicts), `hqcalendar` (sync, Google-first writes, invitations, RSVP, free/busy, privacy, scheduling), `hqinvest` (institution files, portfolio math), `hqfinance` (SimpleFIN), `hqrules`, `hqdocs` (files, orders, reservations), `hqask` (search, AI permissions).
- `npm run smoke` and `npm run smoke -- --connected`: every page, four width/theme passes, no errors, no sideways scrolling; median draw about 26–32 ms.
- Browser checks at 1440 and 390 px for every new screen (screenshots in the archive).

## Known limitations

- No real account has been connected: the Google, SimpleFIN and Claude paths are verified against stand-ins only.
- Google recurring events: one occurrence can be skipped from Ash HQ; changing one occurrence's time is done in Google Calendar.
- Institution file profiles come from published layouts, not your files; Coinbase's column names in particular weren't confirmed from an official page.
- SimpleFIN gives investment balances, not holdings; holdings come from broker files.
- Realized gains use average cost from imported activity, which can differ from your broker's lots.
- Document files aren't in Ash HQ's JSON backups (the database's backups hold them).
- Ask Ash keeps the conversation only in the open page.
- The order and reservation readers know common phrasings in English; others aren't recognised (nothing is guessed).

## Waiting on the owner

See `OWNER_SETUP.md`: set `TOKEN_KEY`; create the Google OAuth client and connect; decide on SimpleFIN; add an Anthropic key if you want Ask Ash; decide about off-site copies of private groups.

## Decisions made without asking (routine)

- Inbox is its own department; the Action Center, Search, Ask Ash, Rules and Connections are global pages.
- The phone tab bar trades Health and Time for Inbox and Actions (both are one tap away from + and More).
- Mail rules and automation rules are separate: mail rules sort categories as mail arrives; automation rules act across departments.
- SimpleFIN was chosen to implement first: read-only, personal, inexpensive, no company application. Plaid, Teller and SnapTrade are documented, not built.
- Document files are limited to PDF and images; no Office files or HTML.
