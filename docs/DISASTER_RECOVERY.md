# Disaster recovery

What to do when something goes wrong, from a bad update to losing the whole server. Each case starts with the least
drastic step. Nothing in Ash HQ restores production data by itself: every restore is a choice, confirmed with a word.
Sign-in problems (password, lost phone, locked out) are in `docs/RECOVERY_GUIDE.md`; backup details in
`docs/BACKUP_AND_RECOVERY.md`.

## How much could be lost

| Situation | Worst case | Why |
|---|---|---|
| A bad update | nothing | a verified backup is taken minutes before every deployment, and again when the new version starts |
| Data deleted or damaged by mistake | up to 3 hours | scheduled backups every 3 hours (when anything changed); deleted records are also kept 30 days |
| The database lost | up to a week, or a night for non-private records | the weekly encrypted off-site archive; the nightly readable Sheet copy; Railway volume backups if enabled |

## A deployment was blocked

Nothing to recover: the gate stopped it before anything changed, and the previous version is still serving.
Data protection → History says which step failed. Fix the cause and release again (`docs/DEPLOYMENT.md`).

## An update misbehaves (code)

Roll back the code: Railway → the service → Deployments → the previous successful deployment → Redeploy. Data is
unaffected by a rollback: older versions read the same data format unless `DATA_FORMAT` was raised, in which case
restore the pre-migration copy as below instead of only rolling back.

## Data is missing after an update

You'll see an "After an update" failure in Data protection (and a notification). Nothing was changed back.

1. Roll the code back (above) so the fault stops.
2. Data protection → Backups → the backup taken when that version started (or the one before the deployment) →
   Restore → **Keep newer work**. Preview first: it shows what comes back and what stays. Type `RESTORE` to confirm.
3. Check the counts in the preview against the ones before the update.

## Something was deleted or overwritten by mistake

- Just deleted: press Undo. The server keeps deleted records for 30 days (Recently deleted), and the off-site
  archive carries them; there's no page listing them yet.
- Anything else: restore the newest backup from before the mistake with **Keep newer work**. It adds back what's
  missing and never removes anything made since.
- Everything wrong and you want the backup exactly: **Replace** (confirmation word `REPLACE`). A safety copy of the
  current state is taken first.

## The database is lost or unreadable

1. If Railway volume backups are on: restore the Postgres volume from Railway's Backups tab. Then check Data
   protection (integrity, counts).
2. Otherwise, from the encrypted off-site archive and the recovery kit, on any computer with Node and this repository:
   ```
   node scripts/recover.mjs check   ash-hq-offsite-DATE.ashx --key-file kit.txt
   DATABASE_URL=… TOKEN_KEY=… node scripts/recover.mjs restore ash-hq-offsite-DATE.ashx --key-file kit.txt --into-empty
   ```
   The restore refuses a store that already holds anything. It re-seals documents with the key in use and checks
   every record against the archive's fingerprints.
3. Without the kit: the readable Sheet copy, or a browser's recovery copy, refills an empty site (Settings shows
   Restore). Private groups are only in the Sheet if you allowed them.
4. Set your password again, then two-step sign-in, passkeys, the Sheet link and connected accounts: credentials are
   never in a backup.

## Looking at a copy without touching production

Start a restored copy isolated: `ASH_ISOLATED=1 npm start` (with its own `DATA_FILE` or `DATABASE_URL`). It makes no
outside requests at all: no mail or calendar syncing, notifications, Autopilot, bank or feed requests, AI or lookups.
Every page shows "Isolated copy". Use this for any second copy of real data, so it can never send, sync or notify as
if it were the live site. Never point a copy, a test or a development server at the production database, and never
restore test or sample data over production.

## The encryption key (TOKEN_KEY) changed or was lost

Don't change anything else. The deploy gate already refuses to deploy with the wrong key. Put the original key back
in Railway → Variables; `docs/RECOVERY_GUIDE.md` covers what to do if it's truly lost.

## Who can act

Only the owner restores. The Ecosystem Bridge (Specular HQ, Entertainment OS) can see three yes/no answers about
backup health and nothing else. No backup, archive or export goes to GitHub or a review archive.
