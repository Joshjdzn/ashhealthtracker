# Recovery guide

Short answers for when something goes wrong. Railway steps happen in your Railway project: open the Ash HQ service, then **Variables**. Adding or removing a variable redeploys the site, which takes about a minute.

## Keep these safe first

1. **TOKEN_KEY.**
   - Copy it from Railway → Variables into your password manager.
   - Without it, encrypted data can't be read: Google and bank connections, documents and (once you switch it on) your records and new backups.
   - Never paste it into a chat, an email or a document.
2. **Recovery codes** for two-step sign-in. Save them when they're shown (in your password manager, or printed and put away). Each one works once.
3. **The recovery kit** (Settings → Security & data → Data protection → Download kit). It opens the weekly encrypted off-site copies if the server is ever lost. It isn't in any backup. Keep it with TOKEN_KEY. Full disaster-recovery steps: `docs/BACKUP_AND_RECOVERY.md`.
4. **An encrypted export** now and then (Settings → Your data → Encrypted export). It opens with a passphrase you choose, so it's safe in iCloud or Google Drive. Keep the passphrase in your password manager.
4. **Keep older backups.** Ash HQ never deletes a downloaded file. Downloaded backups from before Sprint 06 are readable JSON: keep them somewhere private, or import and then re-download them as encrypted exports.

## I forgot my password

1. On Railway, make sure `APP_PASSWORD` holds a password you know. Add it if it's missing.
2. Add `PASSWORD_RESET` with the value `1`.
3. After the redeploy, sign in with `APP_PASSWORD`. (Two-step sign-in, if it's on, still asks for your code.)
4. Set a new password in Settings, then **remove** `PASSWORD_RESET`. It only applies once, but it's tidier to remove it.

## I lost my phone (authenticator)

- On the code page, type one of your **recovery codes** instead of the 6-digit code.
- Or use a **passkey** on another device ("Use a passkey instead").
- Once you're in: Privacy & security → two-step sign-in → **Replace** (set up the new phone), then **Make new codes**. In Devices & sessions, sign out the lost phone with **Lost device**.

## I lost my phone and my recovery codes, and I have no passkey

1. On Railway, add `SECURITY_RESET` with today's date as the value (any text works; it applies once per value).
2. After the redeploy, two-step sign-in is off, passkeys are removed and every session has ended. Sign in with your password.
3. Set up two-step sign-in again, then remove `SECURITY_RESET`.

Being able to change Railway variables is the proof that you own the site, so keep your Railway account protected with its own two-step sign-in.

## "Too many tries. Wait…"

- Limits reset after 15 minutes; none are permanent.
- A device you've signed in on before has its own allowance, so try from your usual phone or computer, or use a passkey.
- If you see this without having made mistakes, someone may be guessing. Check Privacy & security → Security activity, and turn on two-step sign-in.

## "Ash HQ's security settings couldn't be read"

New sign-ins are paused; devices already signed in keep working. This means the sealed security settings were changed in the database, or TOKEN_KEY changed.

- If TOKEN_KEY was changed, put the previous value back.
- Otherwise, use `SECURITY_RESET` as above.

## TOKEN_KEY was changed or lost

- **Changed by mistake:** put the old value back on Railway. Everything opens again.
- **Truly lost:**
  - Privacy & security → Encryption key → "start fresh with this one" (nothing is deleted).
  - Reconnect Google and banks, and make new upload tokens and backup links.
  - Email syncs again by itself.
  - Restore document files from a documents archive.
  - If you had switched on record encryption, your records can't be read on this server any more. Restore from:
    - an **encrypted export** (your passphrase);
    - a readable export or download;
    - the **Google Sheet** off-site copy (without private groups unless you'd allowed them);
    - a backup taken before encryption, which is kept for good. Download it: Settings → Backups → the "Kept for good" one → Download.

## A backup says it's damaged

Its checksum didn't match, so Ash HQ refuses to restore it. Verify another one (Settings → Backups → Verify) and roll back to that. Damaged backups are never used.

## Restoring from the Google Sheet with two-step sign-in on

Use the Sheet's menu → Restore. It asks for your password, then for a code. If your copy of the script is older and doesn't ask, copy the new script from Settings → Backups → Google Sheet.

## A device was lost or shared

Devices & sessions → that device → **Lost device**. It's signed out at once, and Ash HQ asks that browser to clear its stored copy the next time it connects. If it never connects again, change your password.

On a shared computer, use **Sign out and clear this browser**.

## Encrypting or decrypting records went wrong

Runs check every value and never delete anything.

- An **interrupted run** carries on by itself after the next start; you can also press "Finish encrypting".
- **Needs attention:** the status lists what was left as it was.
- To go back completely: "Decrypt my records". You can also roll back to the protected backup.
