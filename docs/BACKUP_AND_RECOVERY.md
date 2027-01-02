# Backup and disaster recovery

Ash HQ protects its data automatically. You never need to back up by hand before an update: every deployment is
backed up and verified first, and stopped if that fails. This page explains what's protected, where copies live,
how they're checked, how to restore without losing newer work, and how to recover if the server is lost entirely.

It follows the same standard as Specular HQ and Entertainment OS: checksummed backups, an inventory of counts and
fingerprints per kind (never contents), verification by restoring into an empty store, "no verified copy, no
deployment", and a history of runs (backup, verify, rehearsal, restore, prune, off-site, integrity, predeploy,
after an update) that
holds no record content. The three apps keep their backups independently. The Ecosystem Bridge carries only three
yes/no answers about backup health, never a backup or anything in one.

Code: `server/backup.mjs` (rollback points, retention, keep-newer restores), `server/protect.mjs` (verification,
off-site archive, recovery key, integrity, rehearsals, the deployment gate), `scripts/predeploy.mjs` (the gate Railway
runs), `scripts/recover.mjs` (standalone recovery), `js/sheetscript.js` (the Google Sheet's script) and
`js/hq/dataprotect.js` (Settings → Security & data → Data protection). Tests: `test/dataprotect.test.js`,
`test/backup.test.js`, `test/sheet.test.js`.

## What is covered

| Layer | Holds | Where |
|---|---|---|
| Rollback points | Every Health day, every Ash HQ record of every kind (Wealth, Health, People, Travel, Journal, Goals, Calendar, Tasks, Loans, Memories and the rest; `DATA_ITEMS`), and personal settings (`DATA_META`) | The database (sealed with the backups key when record encryption is on) |
| Encrypted off-site archive, weekly | Everything above, plus document files, photos, recently deleted records and integration settings without any key or token | Hidden "Vault" tabs in your Google Sheet, outside Railway, sealed to your recovery key |
| Readable Google Sheet copy, nightly | Everything except the private groups you haven't allowed off-site | Your Google Sheet |
| Browser recovery copy | Non-private records, refreshed as you use the site | Each browser you use |
| Railway volume backups (optional) | The whole database volume | Railway (your plan's setting; see Owner actions) |

Never in any backup: your password, passkeys, two-step secrets, session cookies, upload tokens, backup links, lookup
and AI keys, connected-account tokens, TOKEN_KEY, or the recovery kit. A restore therefore can't lock you out or
re-enable an old credential. After a disaster recovery you set sign-in and connected accounts up again.

## When backups happen

- **Before every deployment** (the gate, below): taken, verified and pinned for 90 days.
- **When a new version starts**: taken if anything changed since the last one. If the new version brings a newer
  data format, the copy is a **pre-migration copy** and kept for good (the newest three).
- **On a schedule**: every 3 hours by default (Settings → Data protection → Automatic backups), only when something
  changed.
- **Before anything that replaces data**: every restore and import takes a safety copy first, and refuses to go
  ahead if it can't.
- **By you**: "Back up now" (kept up to 30).

## Retention and the storage limit

Rollback points are kept in tiers (`retentionPlan`, pure and tested):

1. Every backup from before this policy started: **never thinned automatically.** Existing backups are preserved.
2. The newest three pre-migration copies, and copies marked "kept for good" (e.g. before record encryption was
   switched on).
3. Pinned copies (taken before a deployment) until their date, 90 days.
4. The newest three, and everything from the last 2 days.
5. Up to 30 you made yourself.
6. The newest of each day for 30 days, of each week for 26 weeks, of each month for 2 years.
7. The newest verified backup, whatever its age.

The storage limit (256 MB to 4 GB, default 1 GB; Settings → Data protection) thins the oldest monthly, then weekly,
then daily copies first. It never removes tiers 1–3 or the newest verified copy, and never removes the only backup,
whatever the limit. If what must be kept exceeds the limit, the section shows storage over the limit instead of
deleting anything.

## How backups are checked

Every backup carries a SHA-256 checksum of its stored bytes and an **inventory**: for each record kind, the count and
a fingerprint of every record (`id:hash`), plus fingerprints of the days and settings. Fingerprints use JSON's view of
the data, so an empty field doesn't count as a change. Kind names and counts are all an inventory reveals.

- **Verification** (after each start, daily, before each deployment and on demand): checksum → decryption → structure
  → fingerprints recomputed and compared → a test restore into a separate, temporary store, read back and compared.
- **Integrity** (in every rehearsal, before each deployment and on demand): the database reads; every record has an
  id and a known kind; every encrypted value opens with the current key; backup checksums (all of them, or the newest
  three in the quick check); every document file opens and matches its checksum; every photo reads.
- **Recovery rehearsal** (weekly, and "Run a recovery test"): integrity, then the newest backup restored in
  isolation (nothing to restore yet counts as passing only while nothing is recorded), then a full off-site archive built, encrypted, opened with the recovery key, checked against its
  fingerprints and restored into an empty temporary store. Live data is never touched.
- **Restore checks**: a restore refuses a backup whose checksum or fingerprints don't match.

Every run is recorded (meta `backupRuns`, the newest 300; the same failure repeated is one entry with a count) with its kind, result, time, size, whether it was encrypted,
the key id and the app version, never contents. A failure sends a notification (the `protect-alert` event: system
category, critical, at most every 12 hours per check) that names the check, not a record. A failure shows under
"Needs attention" until the same check passes again.

## The deployment gate

`railway.json` runs `node scripts/predeploy.mjs` before each new version goes live (`deploy.preDeployCommand`, with
`preDeployTimeoutSeconds: 600`). It:

1. connects to the database (5 tries with backoff);
2. checks the encryption key still opens the vault canary (a changed or missing TOKEN_KEY blocks the deployment
   before anything is written);
3. runs the quick integrity check;
4. takes a backup, pinned for 90 days (a pre-migration copy, kept for good, when the data format is older);
5. verifies it (checksum, fingerprints, test restore);
6. checks that the new version reads every record;
7. **rehearses the new version's migrations** (`server/migrations.mjs`) on an isolated copy restored from that
   backup: a temporary file store with no server, jobs or network. It blocks the deployment if any record or day is
   missing afterwards, if the data isn't readable, or if records were rewritten without a raised `DATA_FORMAT` (which
   is what makes step 4 keep a pre-migration copy for good).

Any failure exits 1: Railway fails the deployment and the version already running keeps serving. The failure is
recorded and you're notified. If the data is in a file on a Railway volume (not Postgres), volumes aren't mounted
during this step, so it allows the deployment and the backup taken when the new version starts (and its verification)
covers it.

**After the new version starts**, the server counts every record, day and setting name before and after its
start-up migrations. The result is a run of kind "After an update" in the history; if anything is missing you're
notified, and nothing is changed back automatically: the backup taken when that version started is the way back
(restore "keep newer"). See `docs/DEPLOYMENT.md` for the whole release pipeline.

**Emergency override**, only if the gate itself is faulty: set the Railway variable `ASH_PREDEPLOY_GATE=off`, deploy,
then remove it. The backup is still taken and checked; only the blocking is skipped.

## Restoring without losing newer work

Settings → Data protection → a rollback point → **Restore…** opens a dialog that shows what would change, in counts:

- **Keep newer work** (the default): records missing now come back, records not touched since the backup go back to
  how they were, and anything you added or changed after the backup stays. A Health day edited since stays as it is
  now. Settings stay as they are now.
- **Replace everything**: a full rollback to exactly how things were, showing how many newer records would be removed.

Either way you type the word (RESTORE or REPLACE), it needs a recent sign-in, the present is backed up first (the
restore is refused if that fails), and the restore itself can be undone from the list. The server enforces the word;
an API call without it is refused.

## The recovery kit

The off-site archive is encrypted to a recovery key made automatically (X25519 key agreement with a fresh key per
archive, HKDF-SHA256, AES-256-GCM, the header bound as associated data). The server keeps the public half for
encrypting, and a copy of the private half sealed with the vault (TOKEN_KEY) so it can rehearse recoveries. Neither is
in any backup.

**Download the kit** (Settings → Data protection → Recovery kit; needs a recent sign-in, logged as a security event)
and keep it outside Ash HQ: a password manager, or printed. Then press "I've stored it". "New key" makes a fresh key
for future copies; the server keeps older keys (up to five) so earlier archives still open, and your old kit opens
them too.

Keep TOKEN_KEY somewhere safe as well: it opens the rollback points held in the database while record encryption is
on, and the server's copy of the recovery key. Ash HQ never shows it.

## The off-site copy

Once a week (Sunday around 4 AM, and "Ash Health → Save the encrypted copy now"), the Google Sheet's script fetches
`/api/offsite.ashx` with its read-only backup link, checks the SHA-256 against the one the server sent, stores it in a
hidden "Vault" tab (the newest six), **reads it back from the sheet and checks it again**, then posts a receipt to
`/api/offsite/ack`. The server only accepts a receipt for a copy it actually sent. The Data protection section shows
the last confirmed copy, and warns after 9 days without one.

It holds everything, private groups included, because only your recovery kit opens it: Google and anyone with the
sheet see ciphertext. (The nightly readable tabs still leave out private groups unless you allow them.) A copy is
capped at 45 MB because Apps Script can't fetch more in one request; document files or photos that don't fit are
listed as left out and remain in the database's own protection. "Ash Health → Download the encrypted copy…" saves one
as a file.

## Disaster recovery

If the Railway service or database is lost:

1. **Get the newest archive**: open your Google Sheet → Ash Health → Download the encrypted copy… (or pick an older one).
2. **Check it** (any computer with Node and a copy of this repository):
   `node scripts/recover.mjs check ash-hq-offsite-DATE.ashx --key-file kit.txt`
3. Either **decrypt** it: `node scripts/recover.mjs decrypt ash-hq-offsite-DATE.ashx --key-file kit.txt --out recovered/`
   which writes `ash-hq-export.json` (import it in Settings → Data on any Ash HQ), `documents/`, `photos/`,
   `recently-deleted.json`, `integrations.json` (settings only) and `inventory.json`,
4. or **restore** it into a new, empty deployment: create the Railway service and Postgres, set `DATABASE_URL` and a
   `TOKEN_KEY` (the old one if you have it, or a new one), then
   `DATABASE_URL=… TOKEN_KEY=… node scripts/recover.mjs restore ash-hq-offsite-DATE.ashx --key-file kit.txt --into-empty`.
   It refuses any store that already holds records, days or files, writes everything, re-seals documents with the new
   key, and reads everything back against the archive's fingerprints.
5. Start Ash HQ, set your password, and set up two-step sign-in, passkeys, the Google Sheet link and connected accounts
   again.

Without the Sheet: a Railway volume backup (if enabled) restores the whole database from Railway's dashboard, and the
readable Sheet copy or a browser copy can refill an empty site (Settings shows "Restore").

## Owner actions

- **Store the recovery kit** (once, and after "New key"). The section shows "Not stored yet" until you do.
- **Update the Google Sheet script** (once): Settings → Data protection → Google Sheet copy → Show script, paste it
  over the old one and run `setup`. That adds the weekly encrypted copy. Until then the off-site tile says "Not set
  up".
- **Railway volume backups** (optional, your choice): Railway → your Postgres service → Backups. Railway offers
  daily, weekly and monthly schedules. On Pro and Enterprise plans, databases made from Railway's templates start
  with all three on; other services start with none. Check the tab to see what's on and what your plan charges for
  backup storage. Ash HQ can't switch this on and doesn't report it as done.
- **Keep TOKEN_KEY** in your password manager.

## Limits, stated plainly

- The off-site copy depends on your Google Sheet's script running; the section shows when it last confirmed a copy.
- Very large document or photo libraries may not fit in the weekly copy (45 MB); what's left out is listed.
- Verification and rehearsals prove a backup restores into a fresh store with every record intact. They don't prove
  anything about Railway's own volume backups, which Ash HQ can't see.
- Nothing here has had an independent professional audit.
