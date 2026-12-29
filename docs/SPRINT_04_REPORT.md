# Sprint 04: production readiness and real-world activation

**Goal:** make Ash HQ dependable before your real Gmail, calendar, bank data and documents go into it. That meant fixing the integration problems the review found, hardening the financial connector, being precise about what is encrypted, giving document files a real backup, and making setup a guided ten-step path.

**Honest status:** everything below was built and tested against stand-ins (the synthetic Google mailbox and calendar, an invented SimpleFIN Bridge, a stand-in DNS and HTTPS layer, a stand-in Claude client). No real Google, SimpleFIN or Anthropic account was used, so passing tests don't prove a live connection works. `OWNER_SETUP.md` says what success looks like for each one.

## Results

- **Tests:** 473 pass (`npm test`). Sprint 03 ended with 451; 22 were added, all listed below.
- **Smoke:** `npm run smoke` and `npm run smoke -- --connected` passed every page after each milestone. The smoke run includes the two new pages, Get connected and Privacy & security.
- **Browser checks:** at 1440 and 390 wide, in both themes, after each milestone (details per milestone).
- **Deploys:** each milestone was pushed to `claude/trusting-bardeen-kysq1o` only after its tests, smoke run and browser check passed.

## M1: Integration correctness

### Google account identity (`server/connections.mjs`, `server/google.mjs`)

**Binding.** A Google connection is bound to Google's stable account id (`sub`), not the address. Older connections are matched by address once, then bound.

**Reconnecting as the wrong account.** If a reconnection signs in as a different account, it is refused and nothing changes: not the tokens, permissions, status or the other connection. The message says which account was used and how to fix it. The grant Google just issued for the wrong account is revoked, unless another connection uses that account (revoking would cut that one off).

**Permissions mirror what's granted now.** They come from the scope Google returns at sign-in and at each token refresh (`include_granted_scopes`).

- A permission you untick on Google's screen is removed here.
- One revoked at Google is dropped at the next refresh.
- Nothing is kept merely because it was granted before.

**A Gmail or Calendar API that isn't switched on** in Google Cloud (`accessNotConfigured`) now reads as a setup step, with the fix ("APIs & Services → Library → Enable"). Before, it read as a missing permission. It stops retrying until you press Sync now.

**"Add another account"** asks Google to show its account chooser.

**Tests:**
- two accounts become two connections;
- a wrong-account reconnection changes nothing, and a stranger's grant is revoked;
- removed and re-added permissions, and a narrower refreshed scope;
- mail stays per account;
- the setup-step error.

### Gmail sync (`server/gmail.mjs`, `server/mailstore.mjs`, `server/db.mjs`)

**Recovery after an expired history checkpoint** now compares what's stored with what Gmail has, instead of only adding what's missing:

- **Scope:** everything stored, from a day before the oldest stored message, or the 90-day window if that's earlier.
- **Deletions:** a stored message the listing doesn't return is checked with Gmail. Only a confirmed 404 removes the copy.
- **Labels the Inbox depends on** (inbox, unread, starred, important, spam, trash, sent, draft) are compared from label listings. No message body is fetched again.
- **Read-only until the listings finish,** so an interruption changes nothing. The next run starts the recovery again.
- Then the normal page-by-page read fetches what's new, from a checkpoint taken before the listing.

**Large mailboxes:**
- Message rows carry their thread, account and labels as tags.
- A new ids-only query (`extIds`) checks existence and reconciles without loading bodies.
- Label fixes are fetched in parallel batches.

**Incremental sync:**
- A message deleted after being added in the same batch is handled.
- A label change without a label list is read again.

**Tests:**
- deletion and label changes during an expired checkpoint;
- an interruption halfway through recovery;
- no duplicates, and back to incremental afterwards.

### Sending once (`server/connectapi.mjs`, `js/hq/inboxview.js`)

**One send per draft, recorded before Gmail is asked:**

- **Gmail answers:** a receipt is kept and the draft goes. A repeat request answers "already sent".
- **Gmail clearly refuses** (permission, rate limit, a bad request): the draft returns as an ordinary draft. Nothing went out.
- **No answer** (a dropped connection, a Gmail 5xx, a server restart mid-send): the draft is **uncertain** and is never sent again automatically.

**After an uncertain send:**
- **Check Sent mail** looks for the Message-ID Ash HQ gave the message. Failing that, it looks for the same subject to the same people.
- Or say **It was sent**, **Keep as a draft**, or **Send again** (which takes a second press).

**Also:**
- Simultaneous presses: the second is refused.
- Autosave can't change or bring back a draft that's being sent or was sent.
- Drafts written in Ash HQ are listed in the Inbox's Drafts box.
- An uncertain send shows a banner on every list and an Action Center item.

**Tests:**
- two simultaneous presses;
- a lost reply that was actually delivered (found in Sent);
- a 5xx with nothing in Sent, then an explicit resend;
- a rate limit that's safe to retry;
- a late autosave.

### Calendar (`server/gcal.mjs`, `js/hq/gcalmap.js`, `js/hq/gcalview.js`, `server/calfeeds.mjs`)

- **One date of a repeating Google event** can be changed or skipped through Google's instances (exceptions), so the series isn't rewritten. Change … only and Skip are in the event's details.
- **Creating is idempotent:** a request key becomes a Google event id. Pressing Create twice, or retrying after a lost reply, makes one event.
- **Time zones:**
  - Until the page reports yours, times use the primary calendar's zone, never the server's UTC.
  - If your zone changes, everything is read again.
  - Weekly repeats follow the event's own zone, where Google applies BYDAY. The browser check found this: a 7am Tuesday event in another zone showed on the wrong day.
- **The same calendar via its ICS address and via Google shows once:** matched by iCalUID or `<id>@google.com`.
- **Tests:** change and skip one date; double create; the zone fallback and re-read; ICS and Google duplicates.

## M2: Financial connector readiness

### One network guard for addresses someone else supplies (`server/netguard.mjs`)

**Allowed:** https on port 443, and public host names only. Every address a name resolves to is checked on the connection itself, so DNS can't switch it between the check and the connection.

**Refused:**
- every IPv6 spelling of a private IPv4 address (mapped, compatible, translated, NAT64, 6to4, Teredo);
- documentation and reserved ranges;
- redirects, unless allowed;
- hidden characters.

Each request also has time and size limits, and errors never repeat the address.

**A bypass fixed in the calendar fetcher.** A hex-written IPv4-mapped literal, `https://[::ffff:7f00:1]/`, passed the old check, and IP literals never reach the DNS guard. The calendar fetcher now uses the shared guard.

### SimpleFIN (`server/simplefin.mjs`)

**Setup tokens and the access address it returns** must be:
- a `/claim/` address at a SimpleFIN host (`*.simplefin.org`, or hosts listed in `SIMPLEFIN_HOSTS` for a bank's own SimpleFIN server);
- https on port 443;
- never an IP address;
- of bounded length, with nothing hidden.

The access address must carry credentials. Requests go through the guard with no redirects.

**Credentials** travel only in an `Authorization` header: never in a URL, an error or a log.

**Custom currencies** (points, miles) are listed but never imported as money. They were being counted as US dollars.

**Protocol requirements** were checked against the official document. All the required items are met: handle a 403 on claim or accounts and warn of a compromised token, HTTPS only, verified certificates, the access URL stored securely, error messages shown sanitised. The recommended custom-currency handling is now done too.

**Tests:**
- every private spelling, and lookalike hosts;
- malformed and unsafe tokens;
- DNS that answers with a private address (never contacted);
- a redirect refused (its target never requested);
- unsafe access addresses refused;
- credentials in a header and in no URL or error.

### Institution research (`docs/FINANCIAL_PROVIDERS.md`)

Coverage for Chase, Vanguard, Fidelity, Robinhood and Coinbase, with verified and third-party findings kept apart:

- The protocol has no holdings.
- Chase and Fidelity are reported working by third parties.
- Vanguard and Coinbase are reported listed.
- Robinhood is conflicting.
- Bridge pricing is $15 a year (official homepage, via search).

### Imports

- Heading lines above the column names are skipped before guessing. The browser check showed an unknown bank file mapping wrongly because of them.
- An unrecognised file can be described by its **shape** (column names and masked values) instead of sharing the statement. There's a test that none of the invented values leak.

## M3: Privacy and recovery

### Encryption at rest for synced and logged content (`server/sealext.mjs`)

**What's sealed:** email messages and conversations, drafts, send receipts, the automation history and the Ask Ash record. The storage layer seals each row before it's stored.

**What stays readable:** ids, dates and structural tags, so lists and counts work.

**Search** uses keyed tokens, so the database holds no words.

All existing mail tests pass unchanged on top of it.

### Key management (`server/vault.mjs`, `server/rekey.mjs`)

- **Fingerprint.** The key is named by a non-secret fingerprint.
- **Canary.** It detects a changed or lost key, and the page explains what it means.
- **Where the key comes from:** `TOKEN_KEY`, a `SESSION_SECRET` variable, or a value stored in the database. The page says which.
- **Migration.** After `TOKEN_KEY` is added, everything moves to it automatically: tokens, calendar addresses, document files, sealed rows and the canary.
- **Starting fresh** after a lost key deletes nothing.

### Document files

Document details were already in backups; the files weren't.

- **The documents archive:** a .zip of every file with a manifest linking each to its record. Identity documents are included only when ticked.
- **Restore** checks each file's SHA-256, re-encrypts it and keeps its id.

### Ask Ash

- **Model choice:** Opus 5.5 (default), Opus 5.6, Sonnet 5.6, Haiku 5.5.
- **Limits, enforced on the server:** look-ups and answer length per question, questions per day, tokens per month. Usage is counted from Anthropic's reports.
- **Record:** a sealed 30-day record of exactly what was sent, which can be switched off or cleared.
- **Categories** are re-checked on the server, with a test where the model asks for money and email it isn't allowed.

### Privacy & security page (`#/security`)

The key's state, what protects each kind of information, backups and off-site copies, and document backup and restore. The full reference is in `docs/PRIVACY_AND_RECOVERY.md`.

**Tests:**
- no plaintext email in the stored file, with search still working;
- a move to `TOKEN_KEY` with nothing lost (byte-identical document, search rebuilt, the connection still syncs);
- a changed key handled without crashing;
- an archive round trip, plus a tampered file, a foreign archive and unsafe names;
- Ask Ash limits, the record and category enforcement.

## M4: Guided connection setup (`#/activate`)

**Ten steps** with their actual state, using the states you named: not set up, ready to authorize, connected, syncing, needs attention, permission expired, unavailable, fully verified. "Fully verified" needs a real (not synthetic) connection that has synced with its Google account id confirmed.

**Copyable values:**
- the Google redirect URI and JavaScript origin, taken from `PUBLIC_URL` or the request's own host;
- variable names;
- the command that makes a key.

Secrets are never asked for.

**Connection health** per connection: permissions, last success per service, records synced, the last recovery, errors, and what it needs.

## M5: First-use experience

**Inbox:**
- a one-time summary of how mail was sorted;
- after you re-sort a conversation, an offer to do the same for that sender, as an ordinary rule you can see.

**Calendar:**
- choosing and marking calendars private (Connections);
- no ICS/Google duplicates;
- working hours linked from Get connected.

**Wealth:**
- **What's missing** per account;
- business accounts marked;
- the connection cards on Accounts and in the Automation Center report the real SimpleFIN state. They used to say nothing could connect.

**Action Center:**
- replies older than 14 days stay in the Inbox's list, so a 90-day first sync doesn't flood it;
- whole kinds can be switched off and back on (overlaps, budget alerts and so on). Safety items can't.

**Rules:** two more internal templates. Internal templates are listed first, and all arrive switched off.

## M6: Visual and usability refinement

- **Compose on a phone:** one title, Cc/Bcc only when wanted, a taller text box, and a Send button that stays in reach.
- **Dark mode:** no black block behind email. The message frame now matches the theme's colour scheme.
- **Rule editor:** mail categories are picked by name instead of typed as ids.
- **Heading tiles:** they use the main icon set. Many headings (wallet, mail, link, home…) had been falling back to a generic grid.
- **Overview setup strip:** leads with the next step instead of "0 of 29".
- **Accounts:** the import tip no longer repeats the "What's missing" card.
- **Found while reviewing this archive's screenshots:** Get connected now says "Next: Google sign-in for Ash HQ" (the step lost its capitals) and "2 categories allowed" (it said "categorys"). Connections no longer says "first read still going" once a first read has finished; a finished first read now counts as up to date.

## Not done, or limited

- **No live verification** of Google, SimpleFIN or Anthropic. The first real connection is yours.
- **Search over encrypted email** matches whole words and word starts, not the middle of a word. A very long conversation is searchable by roughly its first 1,000 distinct words.
- **Records** (money, calendar, journal, health) are protected by sign-in and database access, not encrypted by Ash HQ. This is deliberate, so they stay restorable without the key (`docs/PRIVACY_AND_RECOVERY.md`). Whether Railway encrypts its disks wasn't checked.
- **Gmail and Message-IDs:** whether Gmail keeps the Message-ID Ash HQ sets is unverified. If it doesn't, Check Sent falls back to subject and recipients and asks you to confirm.
- **New Ask Ash model ids** (Opus 5.6, Sonnet 5.6, Haiku 5.5) haven't been called. A wrong id shows Anthropic's error.
- **Holdings** from an unknown broker still need its file format added to `PROFILES`. There is no general holdings column picker yet.
- **Portfolio charts** were not redesigned this sprint.
