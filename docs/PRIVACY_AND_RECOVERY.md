# Privacy, encryption and recovery

How each kind of information in Ash HQ is protected, where it's copied, and how to get it back. This is written to avoid overstating anything. The same summary is in the app under **Privacy & security** (`#/security`).

## Three kinds of protection

| Protection | What it means | What it doesn't mean |
|---|---|---|
| **Sign-in** | Every page and API needs your password (a signed cookie). | Nothing about the database itself. |
| **Encrypted by Ash HQ** (application-level) | Sealed with AES-256-GCM by the vault (`server/vault.mjs`) *before* it reaches the database. A copy of the database alone can't read it. | If someone has both the database and the key (`TOKEN_KEY`, or the session secret when there's no `TOKEN_KEY`), they can read it. The server must be able to read it to use it. |
| **Database access only** | Stored as it is in Postgres (JSONB) or the local file. Anyone who can open the database (your Railway account, its `DATABASE_URL`) can read it. | Whether Railway encrypts its disks is Railway's to say. It wasn't checked. |

## What is protected how

| Information | Where it lives | Protection | In the JSON backups | Off-site copy (Sheet, link) |
|---|---|---|---|---|
| Google tokens, SimpleFIN access address | meta `connections` | Encrypted by Ash HQ | Never | Never |
| Secret calendar (ICS) addresses | meta `calfeeds` | Encrypted by Ash HQ | Never (re-add after a restore) | Never |
| Email messages (bodies, headers, attachment names) | ext `mmsg` | Encrypted by Ash HQ | No: synced again from Gmail | Never |
| Email conversations (subject, people, preview, categories) | ext `mthr` | Encrypted by Ash HQ. The search column holds keyed tokens, not words | No | Never |
| Drafts written in Ash HQ, send receipts | ext `mdraft`, `msent` | Encrypted by Ash HQ | No | Never |
| Automation history | ext `rulelog` | Encrypted by Ash HQ | No | Never |
| What Ask Ash sent (30-day record) | ext `ailog` | Encrypted by Ash HQ | No | Never |
| Document files | blobs | Encrypted by Ash HQ, checked against SHA-256 on read | No: use the documents archive | Never |
| Your email corrections and "handled" marks | meta `mailstate` | Database access only (ids, not mail) | Yes | Never |
| Document details (title, dates, notes) | items `doc` | Database access only | Yes | Only if you allow "documents" (identity documents never) |
| Money: accounts, transactions, holdings, trades | items | Database access only | Yes | Only if you allow "finance" |
| Calendar events, including synced Google ones | items `event` | Database access only | Yes | Only if you allow "calendars" |
| Journal, private decisions, people, trips | items | Database access only | Yes | Only if you allow each group |
| Health logs, tasks, goals, everything else | days, items | Database access only | Yes | Yes |

### Why records aren't encrypted by Ash HQ

- **Restorable without the key.** Your records must come back from a backup even if the encryption key is lost. Encrypting them with a key held in the same Railway project would protect little against a full project compromise, and losing the key would lose your records.
- **The page needs them.** The app sends records to your browser to work offline.
- **The safeguards that apply** are sign-in, the private groups kept out of off-site copies, discreet notifications, and Ask Ash's category permissions.

### Search over encrypted email

Each word of a conversation's search text, and its first 3 to 6 letters, becomes `HMAC-SHA256(index key, word)`, cut to 48 bits. The index key is derived from the same key material as the vault.

- **What the database holds:** tokens, never words.
- **How matching works:** by whole word, or by the start of a word.
- **Limit:** a very long conversation is searchable by its first 5,000 tokens, roughly its first 1,000 distinct words.

## The encryption key

| Where the key comes from | What the page says | Protection against a copy of the database |
|---|---|---|
| `TOKEN_KEY` set on Railway | "Dedicated key in use" | Yes: the key isn't in the database |
| `SESSION_SECRET` set on Railway, no `TOKEN_KEY` | "No dedicated key" | Yes, but the key is shared with sign-in, and identity documents are refused |
| Neither (the default) | "Key stored with the data" | **No**: the secret is stored in the database, next to what it seals |

**Adding `TOKEN_KEY` later is safe.**

1. Everything sealed before still opens with the previous key.
2. The migration (`server/rekey.mjs`) then re-seals with `TOKEN_KEY`: connection tokens, calendar addresses, document files, email, drafts and logs, and finally the canary. Email summaries are rebuilt so their search tokens use the new key.
3. It runs on its own about eight seconds after each start, and from **Privacy & security → Move them now**.
4. It never deletes anything and can run again at any time.

**Changing or losing `TOKEN_KEY` can't be undone.** The vault keeps a small value sealed with the key in use (the canary). If the canary won't open, the page says "The key changed" and explains:

- **Put the old value back** on Railway and everything returns.
- **If it's gone:**
  - Google and bank connections ask to be reconnected.
  - Email syncs again on its own.
  - Drafts, the automation history and the Ask Ash record sealed with the old key can't be read.
  - Document files sealed with the old key stay stored but unreadable. Restore them from a documents archive.
- **"Start fresh with this one"** writes a new canary. It deletes nothing.

**No key value appears anywhere Ash HQ writes.** That covers responses, logs, the page, exports, backups and the review archive. The page shows a 10-character fingerprint (`HMAC(key, "ash key id")`), which names the key without revealing it.

## Backups and recovery

Automatic, verified backups, the weekly encrypted off-site archive, the recovery kit, the deployment gate and disaster
recovery are described in full in `docs/BACKUP_AND_RECOVERY.md`. In short: every deployment is backed up and verified
first (or stopped); backups are checked by restoring them in isolation; restores keep newer work by default and need a
typed word; and once a week an archive of everything (document files and photos included) is encrypted to a recovery
kit you keep outside Ash HQ and stored in your Google Sheet, where Google can't read it.

| What | How it's backed up | How to get it back |
|---|---|---|
| Your records (health, tasks, money, calendar, journal, documents' details, rules, settings) | Verified rollback points in the database (daily, weekly and monthly tiers, pinned copies before each deployment, pre-migration copies kept for good), the weekly encrypted off-site archive, and the nightly readable Sheet copy within its privacy rules | Settings → Data protection → Restore… (keep newer work, or replace everything) |
| Financial data | Part of the records above (accounts, transactions, holdings, trades, import mappings) | As above. CSV imports can also simply be imported again: duplicates are skipped |
| Document details | Part of the records (`doc` items) | As above |
| **Document files** | **The weekly encrypted off-site archive** holds them (up to 45 MB a copy; recover with `scripts/recover.mjs`). Also **the documents archive:** Privacy & security → Download all files (.zip). It holds the files as uploaded (JPEG location removed) and `ash-documents.json`, which links each file to its record. Identity documents are only included when ticked. The archive isn't encrypted, so keep it somewhere private | Privacy & security → Restore files from an archive. Each file is checked against the SHA-256 recorded when it was archived, encrypted with the current key, and stored under its original id, so restored records find it. Files already present are kept. Identity documents wait until `TOKEN_KEY` is set |
| Automation rules (`autorule`) and Inbox rules (`hq.mail.rules`) | Part of the records and settings | As above |
| External account configuration (which accounts, permissions, calendar choices, bank account mapping) | **Credentials are never backed up.** The encrypted off-site archive keeps the non-secret settings (providers, choices, statuses) with every key, token and private address removed | Reconnect after a restore. The calendar and bank choices are quick to redo, and synced data comes back by syncing |
| Email, synced calendar events | Gmail and Google Calendar are the source | Synced again after reconnecting. Synced events are also in the record backups |

### Restoring on a new server

1. Set `TOKEN_KEY` (and the Google variables) on the new service.
2. Either restore the newest encrypted off-site archive into the empty database with `scripts/recover.mjs restore …
   --into-empty` (records, documents and photos in one step; see `docs/BACKUP_AND_RECOVERY.md`), or restore the latest
   JSON backup and then the documents archive.
3. Reconnect Google and SimpleFIN from **Get connected**.

## Ask Ash

- **Off by default.**
- **Categories:** it sees only the ones you tick. Each read-only tool checks the allow-list on the server before reading. A tool for a category that isn't allowed returns "isn't allowed" with no data, even if the model asks for it (tested).
- **Never sent:** journal entries, health logs, document files, anything marked private.
- **Limits, enforced on the server:** look-ups per question (1–6), answer length, questions per day, and tokens per month (from Anthropic's reported usage).
- **Model:** Claude Opus 5.5 by default. Opus 5.6, Sonnet 5.6 and Haiku 5.5 can be chosen.
- **Record:** each question, every tool result exactly as it was sent, and the answer. Kept 30 days, encrypted at rest. It can be switched off or cleared.
- **Verification:** tested against a stand-in client only. No real Anthropic call has been made from this code.
