# Ash HQ: activation guide

What to do, in order, to move from invented test data to your real accounts. Ash HQ's **Get connected** page (More → Get connected, or `#/activate`) walks through the same steps and shows each one's actual state as you go.

**Nothing has been verified against a real account yet.** Every connector was built and tested against labelled stand-ins: a synthetic Google mailbox and calendar, an invented SimpleFIN Bridge, and a stand-in Claude client. Your first real connection is the first live test. Each step says what success looks like, so you can tell whether it worked.

**Never paste a secret into a chat**, including this one. That means a password, client secret, token, API key or SimpleFIN setup token. Secrets go only into Railway → Variables, into Google's own pages, or into Ash HQ's own form for that purpose.

**Sprints 05 and 05.1 changed nothing in these steps.** One optional extra, off by default: once Health Auto Export is sending, Settings → Apple Health → Sleep from Apple Health → **Fill gaps** lets Apple's nights fill the days you haven't logged sleep for (yours always win; achievements still count only yours). It hasn't been tried against a real export yet, so leave it off unless you want to test it. The new pages (command center, Briefing, Life Map, Year plan, Captures, Cash flow, Personalize) need no setup and no account; they use whatever you record or connect. After you connect accounts, the Briefing's email section and the Inbox's sync line start showing real states, and Cash flow fills from imported or synced transactions. Personalize (More → Personalize) is a good first stop: your day's end (3 AM), week start, clock, working hours and which departments you use.

## Sprint 08: what's new for you, and what to do (all optional, no accounts needed)

Nothing in Sprint 08 connects to anything, and nothing changes until you use it. Your data, sign-in, two-step, passkeys, encryption, Google connections and backups are untouched. In order of value:

1. **Overview.** It now opens with Today, Needs you and Coming up. Overview → Customize turns any of them off; your widgets follow underneath.
2. **Autopilot** (Overview → Autopilot, `#/autopilot`). Look through what it proposes, each with its reason. If you like what "Categorise transactions you've categorised before" does, switch it on to let it run by itself. Each change is listed in its history with Undo. It never sends, pays, buys, cancels, books or invites anyone.
3. **Specular on the calendar.** Calendar → View options → Specular commitments: words in a title (such as "Specular"), categories or calendar names. Those events get a briefcase and a Specular view. Nothing is copied to or from Specular HQ.
4. **Calendar templates.** Open an event you repeat often and choose "Save as template". New events then offer it in one tap.
5. **Calendar hours.** If you kept the calendar on the full day, it now fits the hours to what's on. If you'd chosen your own hours before, they stay; "Fit to the day" is in View options.
6. **Savings milestones.** Add your own milestones to a savings goal (otherwise quarters are shown). The pace comes from your recorded contributions.

**Decisions only you can make:** which Autopilot detectors may run on their own (none do until you switch them on), and what counts as a Specular commitment.

## Sprint 07: what's new for you, and what to do (all optional, no accounts needed)

Travel and Wealth work with what you enter or import; nothing new connects to anything. In order of value:

1. **Your trips.** Open Travel (shortcut V). Existing trips move their bookings into the new reservation records the first time you open each trip (nothing is lost; the old list stays on the trip). Add who's coming, destinations and budgets in the trip editor.
2. **Bookings from email.** In the Inbox, open a booking confirmation and choose the trip action: Ash HQ proposes new, changed or cancelled reservations and changes nothing until you press it.
3. **Exchange rates.** If you travel or spend in another currency, add the rate you want used (Wealth → Accounts → Exchange rates, with its date). Without one, those amounts are shown as not counted rather than guessed.
4. **Subscriptions.** Wealth → Subscriptions: add the services you pay for, or confirm the ones found in your transactions. Add trial end dates; cancellation links open the service's own page (Ash HQ never cancels anything).
5. **Cards and loans.** Add your card's limit, due day and minimum, and any loans (lent or borrowed) with their terms; record payments as they happen. The calendar then shows money dates.
6. **Shared expenses.** Record shared costs on a trip or in Shared expenses; import a Venmo statement CSV (Venmo → Statements) to record repayments (previewed first, duplicates skipped).
7. **Category colours.** Time log → Categories: each category now has a colour and icon on the calendar; change any colour there. For Google events you can't edit, open the event and choose "Show … as" to colour events by their name, locally.
8. **Overview.** Overview → Customize: add the Subscriptions, Net worth, Shared & owed, Loans and "Money: worth knowing" widgets if you want them (the recommended layouts include them; your current layout isn't changed).
9. **Ask Ash (if you use it).** Ask Ash → What Ash may see: Trips and Money now cover more (bookings, preparation, subscriptions, money dates, loans, balances with people). Confirmation codes, seats, notes, travel documents and account numbers are never sent. Leave them unticked if you'd rather not.
10. **Sharing a trip.** Trip → Share: tick what to include; a link needs you to confirm it's you, expires, and can be turned off. Anyone with the link can read the copy until then.

**Decisions only you can make:** which trips or costs to share and with whom; whether to allow Trips and Money for Ask Ash; whether to include Travel and Finance in off-site copies (Settings → Ash HQ → Off-site copies; both are left out by default).

## Before anything else: your security setup (Sprint 06, about 10 minutes)

Open **Privacy & security** (More → Privacy & security). The card at the top walks through these steps and ticks each one off by its real state:

1. **Authenticator app.** Press Set up, scan the code with Google Authenticator, Microsoft Authenticator, 1Password or iCloud Passwords, and type the 6-digit code.
2. **Recovery codes.** Save the ten codes in your password manager (or print them), then tick "I've saved these codes". Each one signs in once if your phone is lost.
3. **A passkey (optional).** "Add a passkey" on your iPhone and Mac signs you in with Face ID or Touch ID.
4. **Your devices.** Devices & sessions lists everywhere you're signed in. Sign out anything you don't recognise, then press "These are all mine".
5. **Backups and the key.** Copy **TOKEN_KEY** from Railway → Variables into your password manager, then press "I've saved TOKEN_KEY and checked my backups".

**Then, before connecting banks:**
- **Encrypt your records** (same page). It takes a backup first, checks every value and can be undone.
- Connect **one** account first (step 8), check what arrives, then add the rest.

If you're ever locked out, [docs/RECOVERY_GUIDE.md](docs/RECOVERY_GUIDE.md) has the steps (`PASSWORD_RESET`, `SECURITY_RESET`).

Nothing above was switched on for you; your existing sign-in keeps working until you finish.

## At a glance

| # | What | Where | Time | Payment | Verified with a real account? |
|---|---|---|---|---|---|
| 1 | Set a dedicated encryption key | Railway → Variables | 2 min | No | Partly: the code paths are tested, not a live Railway deploy with the variable |
| 2 | Create your Google sign-in (OAuth client) | Google Cloud console, then Railway | 15–20 min | No | No |
| 3 | Connect your first Gmail account | Ash HQ → Get connected | 2 min | No | No |
| 4 | Connect more Gmail accounts | Ash HQ → Get connected | 1 min each | No | No |
| 5 | Connect Google Calendar | Ash HQ → Get connected | 2 min | No | No |
| 6 | Allow organising, sending or changing events (optional) | Ash HQ → Connections | 1 min each | No | No |
| 7 | Import your financial history | Your bank's and broker's websites, then Ash HQ → Wealth | 10–30 min | No | Against invented files of each institution's published layout only |
| 8 | Connect SimpleFIN Bridge (optional; after the security setup above) | bridge.simplefin.org, then Ash HQ → Connections (asks you to confirm it's you) | 15 min | Yes: $15 a year (Bridge's own page; check at sign-up) | No |
| 9 | Turn on Ask Ash (optional) | console.anthropic.com, then Ash HQ → Ask Ash | 5 min | Yes: per use, at Anthropic's API prices | No |
| 10 | Choose a few automations (optional) | Ash HQ → Rules | 5 min | No | Against synthetic data only |
| — | Back up your document files (after adding papers) | Ash HQ → Privacy & security | 1 min | No | Yes, end to end in tests (download, wipe, restore) |

## 1. A dedicated encryption key (do this first)

**Why.** Ash HQ encrypts these with a key:

- connection tokens and secret calendar addresses;
- synced email, drafts, the automation history and the Ask Ash record;
- document files.

Without `TOKEN_KEY`, that key comes from a secret kept in the same database. A copy of the database would then hold both the lock and the key.

**Do this**
1. Make a long random value. On a Mac or Linux terminal, `openssl rand -base64 48` does it.
2. Save it in your password manager **first**.
3. Railway → your Ash HQ service → **Variables** → **New variable**. Name `TOKEN_KEY`, value the random text. Save; Railway redeploys.

**Success looks like**
- **Privacy & security** shows "Dedicated key in use" and a key fingerprint.
- Step 1 on **Get connected** turns green ("Fully verified") once the move to the new key finishes, a few seconds after the restart.

**Know this**
- Adding the key now is safe. Whatever was sealed before moves to it automatically.
- **Never change or delete it afterwards.**
- If it's lost, Google and bank connections must be reconnected, and document files must be restored from an archive.
- Your records (money, calendar, journal, health) don't depend on it.

## 2. Your Google sign-in (OAuth client)

Ash HQ uses **your own** Google Cloud client, so no one else's app holds access to your mail. Get connected shows the exact addresses below with Copy buttons.

**Do this**
1. Open [Google Cloud console](https://console.cloud.google.com/projectcreate) and create a project (any name, like "Ash HQ").
2. **APIs & Services → Library**: enable **Gmail API** and **Google Calendar API**.
3. **Google Auth Platform / OAuth consent screen**:
   - app name and your email;
   - audience **External**;
   - add your Gmail address(es) as **test users**.
4. **Clients → Create client → Web application**:
   - **Authorised JavaScript origin:** `https://<your Railway domain>`
   - **Authorised redirect URI:** `https://<your Railway domain>/api/connect/google/callback`
5. Railway → Variables: add `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` from that client. Add `PUBLIC_URL` only if you use a custom domain. Railway redeploys.
6. **Avoid weekly reconnecting.** While the app's publishing status is **Testing**, Google ends access after 7 days. Switch it to **In production**: no review is needed for your own use. Google then shows an "unverified app" notice that you can pass for your own app.

**Success looks like:** Get connected step 2 says "Ready to authorize" (and turns "Fully verified" after your first sync).

**If something's wrong**
- "Needs a setup step: the Gmail API isn't turned on": go back to step 2 and enable that API, then press **Sync now**.
- A `redirect_uri_mismatch` error from Google: the redirect URI must match exactly, including `https://` and no trailing slash.

## 3. Your first Gmail account

**Do this:** Get connected → **Connect Gmail**. On Google's screen, choose the account and keep only **Read your email** ticked to start.

**Success looks like**
- **Connection health** shows the account with "account id confirmed", "Email just now" and a count of conversations.
- The Inbox shows a one-time summary of how mail was sorted.
- The first read covers the last 90 days, in batches. Expect a few minutes for a large mailbox.

**Know this**
- A reconnection that signs in as a different Google account is refused, and nothing changes.
- If you untick a permission on Google's screen, it's removed here too.

## 4. More Gmail accounts

**Do this:** Get connected → **Add another account**. Google shows its account chooser; pick the other account. Name each connection and mark it personal or business in Connections.

**Success looks like:** each account appears separately in Connection health and in the Inbox's account list. Their mail never mixes.

## 5. Google Calendar

**Do this**
1. Get connected → **Connect Calendar** (read-only first).
2. In Connections, switch off calendars you don't want, and mark private ones (kept off-site and out of search and notifications).
3. Set your working hours in the Setup Center.

**Success looks like:** events appear in Time → Calendar with their Google calendar's name, and Connection health counts them.

**Know this:** a calendar you already subscribe to by its secret iCal address isn't shown twice. Its copies give way to the connected calendar's events.

## 6. Organising, sending and changing events (optional)

**Do this:** Connections → **Allow more**: *Organise your email*, *Send email you write here*, *Change your calendar events*. Each is a separate Google permission.

**Success looks like:** Archive, star and Send become available in the Inbox; Edit, Change one date only and Skip appear on Google events.

**Know this**
- Sending always goes through a review step and your press.
- If Gmail doesn't confirm a send, the draft is kept and marked "Not confirmed". Ash HQ never sends it again on its own: check Sent first.
- Anything that would email guests is previewed.

## 7. Your financial history

**Do this**
1. Download CSV files:
   - **Chase:** account → download icon → CSV.
   - **Fidelity:** Positions and History → Download.
   - **Vanguard:** Transaction history → Download CSV.
   - **Robinhood:** Reports and statements → account activity.
   - **Coinbase:** Statements → Transaction history → CSV.
2. Import them: Wealth → Transactions → **Import CSV** for banks, Portfolio → **Import a file** for brokers.

**Success looks like**
- A preview with the columns already set ("Recognised: Chase…"), then the transactions in Wealth.
- Accounts shows **What's missing** for any gaps: no balance, months without transactions, no holdings.

**If a file isn't recognised:** pick the columns once and they're remembered for that bank. To get the format supported automatically, use **Not recognised? Get this format supported without sharing the file**. It gives a *shape*: column names and masked values, with no amounts, names or account numbers.

## 8. SimpleFIN Bridge (optional, paid)

**What it gives:** read-only balances and transactions, synced every few hours. It can't move money, and Ash HQ never sees your bank password. The protocol has no holdings, so use broker files for those.

**Do this**
1. Sign up at bridge.simplefin.org.
2. **Before paying**, search its institution list for your banks. Third-party sources:
   - report that Chase and Fidelity work;
   - list Vanguard and Coinbase;
   - conflict on Robinhood.

   None of this is verified (details in `docs/FINANCIAL_PROVIDERS.md`).
3. Connect your institutions there, then create a **setup token**.
4. Ash HQ → Connections → **Connect banks and brokers**. Paste the token there (only there). For each account Ash HQ lists, choose **Add as new**, one of your existing accounts, or **Don't import**, and how far back.

**Success looks like:** Connection health shows "Bank just now" and counts of accounts and transactions; Accounts marks synced accounts.

**Know this**
- A token works once. If Ash HQ says it was already claimed and you didn't use it, disable it at the Bridge.
- Only SimpleFIN hosts (`*.simplefin.org`) are contacted, never a redirect or an internal address.

## 9. Ask Ash (optional, paid per use)

**Do this**
1. Create an API key at console.anthropic.com.
2. Paste it in Ash HQ → Settings → Food lookup, or set `ANTHROPIC_API_KEY` on Railway.
3. Ask Ash → tick **Let Ash answer questions with Claude**.
4. Tick only the categories you want it to see, and check the limits (questions a day, tokens a month).

**Success looks like:** an answer that lists what was sent, and an entry under **What was sent** with each look-up exactly as it went to Anthropic.

**Know this:** it never receives journal entries, health logs, document files or anything marked private, and it can't change anything.

## 10. A few automations (optional)

**Do this:** Rules → **Start from a template**. Each is added switched off. Press **Test on the last 30 days**, then turn it on. Templates that only sort and remind inside Ash HQ come first. The one that archives in Gmail also needs the *Organise* permission and a tick on the rule.

**Success looks like:** the rule's history shows what it did. A rule that fires more than 60 times in an hour pauses itself.

## Back up document files

**Do this:** after adding important papers (and about monthly), go to Privacy & security → **Download all files (.zip)**. Keep the archive somewhere private; it isn't encrypted. Tick *Include identity documents* only if you want those in it.

**Success looks like:** a .zip with your files and `ash-documents.json`. **Restore files from an archive** brings them back with their original ids, after checking each file's fingerprint.

## Sprint 09: what's new and what you might do (all optional)

Nothing is required after this update. Your accounts, sign-in, two-step sign-in, passkeys, encryption keys, Google connections, backups and records are untouched. Automation that acted by itself before (a detector you trusted in Sprint 08) still does. Nothing new acts by itself until you switch it on.

1. **Autopilot now runs on the server** (Autopilot page). It checks every 30 minutes and after each sync, even with no browser open. The top card shows when it last ran and when it runs next. You can pause it, simulate, dry-run or run it now. Each check has a level: Off, Observe, Propose or Auto. Only three checks can be set to Auto (categorise, subscription links, trip expense links); doing that asks you to confirm it's you. Every change it makes is in History with Undo.
2. **Connections Centre** (search "Connections Centre" with ⌘K, or More on a phone; address #/connect) lists every provider with its real status, what it can do, its permissions, the import alternative and how to connect. Nothing shows as connected unless it is.
3. **Notifications** now include travel, money and automation topics (following your Ash HQ setting until you change them), combined when there are several, with Snooze and a delivery history.
4. **Ask Ash** (if you use it) can answer "what needs my attention", "how has my spending changed", "what lands during my trip" and "where could I save time next week", with links to the records. It still sees only the categories you allow, never health or private records.
5. **Trips** show "Ready to go" (bookings, stays, check-in, documents, prep, packing, clashes, what lands at home, costs and time zones), all worked out from your records. **Keep offline on this device** (trip overview) saves a non-sensitive itinerary for when there's no signal; it's removed two days after the trip.
6. **The Overview** is shorter: Today, Needs you and the week first, then one line per department that opens to its widgets. Customize chooses the quick actions, or switches back to one grid.
7. **Settings** shows one group at a time (General, Health, Notifications, Security & data, or Everything).
8. **iPhone and iPad.** Add Ash HQ to the home screen from Safari for full screen, notifications and the icon badge. In Settings → General → iPhone, iPad and Mac you'll find:
   - the **Shortcuts and Siri** addresses. Make a shortcut with "Open URLs" and, say, "…/#/do?a=water&ml=250", then say its name to Siri. Ash HQ opens and asks you to confirm.
   - a haptics switch for this device.
   "Scan a document" (quick add) takes a photo straight into a new document.
9. **If the session ends while you're editing,** your change is kept and the corner says "Signed out · Sign in again". Sign in in the new tab, come back, and it's sent.

Decisions only you can make (nothing was done about them):
- Letting any more checks act by themselves.
- A token-based API for hands-free Siri logging (a new outside permission; see `docs/APPLE_INTEGRATION_ROADMAP.md`).
- A private calendar feed for Apple Calendar (a new outside-facing link).
- Whether to build a small native iPhone companion app, which needs the paid Apple Developer Program.
- Allowing two download hosts in the development environment so Safari's engine can be tested there (`docs/IOS_COMPATIBILITY_REPORT.md`).

## Your decisions

- Set `TOKEN_KEY` (recommended now).
- Create the Google client, then which Gmail accounts and calendars to connect, with which permissions.
- Whether to pay for SimpleFIN Bridge or stay with CSV files.
- Whether to add an Anthropic key for Ask Ash, which categories it may see, and its limits.
- Whether any private group may go to the off-site link or Google Sheet (Settings → Ash HQ → Off-site copies).

## Integration status

- **Implemented, awaiting your authorization:**
  - Gmail: read, organise, send.
  - Google Calendar: read, write, invitations, change one date of a series.
  - SimpleFIN Bridge.
  - Ask Ash.
- **Implemented, tested against invented files only:** imports from Chase, Fidelity, Vanguard, Robinhood and Coinbase.
- **Fully implemented, no outside service involved:** synthetic test accounts, calendar subscriptions (ICS), document storage and the documents archive, the encryption key migration, and everything added in Sprint 05 (plain-words scheduling and capture classification run locally, without AI).
- **Not implemented:** Plaid, Teller, SnapTrade, Coinbase's own API (Sprint 03's research is in `docs/SPRINT_03_REPORT.md`).

## Sources

- **Google:**
  - Testing status and 7-day refresh tokens: support.google.com/cloud/answer/10311615
  - Unverified apps: support.google.com/cloud/answer/7454865
- **SimpleFIN:** the official protocol document (read this sprint), and [bridge.simplefin.org](https://bridge.simplefin.org) for pricing.
- **Institution coverage (third-party):** listed in `docs/FINANCIAL_PROVIDERS.md`.
