# Automated backups

What runs on its own to protect Ash HQ's data, how often, where you see it, and what happens when something fails.
It all runs on the server, whether or not anyone is using the site or working on it. The full detail (retention
tiers, verification steps, the off-site format, restores) is in `docs/BACKUP_AND_RECOVERY.md`.

## What runs, and when

| What | When | Where the copy lives |
|---|---|---|
| Backup | every 3 hours when something changed (Settings → Data protection → Automatic backups) | the database |
| Backup before a deployment | every deployment, before it goes live; verified; pinned 90 days | the database |
| Pre-migration copy | a deployment that brings a newer data format; kept for good (newest three) | the database |
| Backup when a version starts | at each start, if anything changed; verified 20 seconds later | the database |
| Safety copy | before every restore or import; the restore stops if it can't be taken | the database |
| Verification of the newest backup | daily (job `protect-daily`) | — |
| Recovery rehearsal | weekly (job `protect-weekly`): integrity, the newest backup restored in isolation, a full encrypted off-site archive built, opened with the recovery key and restored into an empty temporary store | — |
| Encrypted off-site archive | weekly, Sunday around 4 AM, fetched by your Google Sheet's script, read back and acknowledged | your Google Sheet, outside Railway |
| Readable Sheet copy | nightly (private groups only if you allow them) | your Google Sheet |
| Retention | after each backup: tiers and the storage limit (default 1 GB) | — |
| Railway volume backups | optional, your plan's setting | Railway |

Every backup is checksummed and carries an inventory (counts and fingerprints per kind, never contents). When record
encryption is on, backups are sealed too. Nothing here needs Claude or the owner to be active.

## Retries and failure recovery

- A failed scheduled backup is retried at the next check, every 10 minutes, until one succeeds.
- The daily and weekly jobs retry with growing waits (1 minute doubling to an hour) after a failure.
- The same failure repeated is one history entry with a count, so retries can't crowd out the history.
- A failure notifies you (critical, system category, at most once every 12 hours per check) and shows under "Needs
  attention" until the same check passes again. Notifications name the check, never a record.
- Nothing is ever restored automatically. A failure leaves the data as it is.

## Protection against deletion and corruption

- Deleted records are kept on the server for 30 days (Undo brings one back) and travel in the off-site archive.
- Restores default to "keep newer": they add and update, and never remove a record you made since the backup.
  Replacing everything needs the confirmation word `REPLACE`.
- Integrity checks (weekly and before every deployment) find records without an id or kind, values that don't open
  with the current key, damaged backups, documents or photos.
- A backup whose checksum or fingerprints don't match is refused for restore.
- Retention never removes the only backup, the newest verified one, pinned or pre-migration copies, or any backup
  from before this policy started.

## What's in a backup

Every Health day and every Ash HQ record of every kind (`DATA_ITEMS` in `server/backup.mjs`: Wealth, transactions,
loans and repayments, investments, subscriptions, goals, habits, people, journals and memories, travel, calendar
events, tasks and the rest) and personal settings (`DATA_META`). The off-site archive adds document files, photos,
recently deleted records and integration settings without keys or tokens.

Never in any backup: passwords, passkeys, two-step secrets, sessions, tokens, API keys, `TOKEN_KEY` or the recovery
kit. Those stay in the live database (sealed) and are checked by name after every update ("After an update"), so an
update can't silently drop sign-in, security or connection settings.

**New data must join the backups.** A new record kind is included automatically (from `KIND_IDS`). A new settings key
holding your data goes in `DATA_META`; a new store of files or settings goes in the off-site archive
(`server/protect.mjs`). Voice recordings and transcripts, when Voice Memory is built, follow the same rule.

## Where to look

Settings → Security & data → **Data protection**: the newest backups, verification, rehearsals, off-site status,
storage use, the recovery kit, and the history of every run (backup, verification, rehearsal, restore, retention,
off-site, integrity, deployment gate, after an update). The Deployment check (⌘K → "deployment") shows counts,
states and dates only.

## One-time setup

In `docs/OWNER_ACTIONS.md` ("Release policy: one-time setup"): store the recovery kit, update the Google Sheet script
once, and decide about Railway's volume backups (your plan may charge for their storage).
