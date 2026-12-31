# Data encryption in Ash HQ

## The key

Everything Ash HQ encrypts depends on **TOKEN_KEY**, a Railway variable (production has a dedicated one). Ash HQ never shows it. Separate keys are derived from it with HKDF-SHA256, so no two purposes share a key:

| Purpose | HKDF label | Used for |
|---|---|---|
| Vault | `vault v1` | Google and SimpleFIN tokens, secret calendar addresses, document files, synced email, drafts, receipts, automation history, the Ask Ash record, the security log |
| Search index | `search index v1` | Keyed search tokens for sealed email (words are never stored) |
| Security settings | `domain security v1` | The two-step secret, recovery-code hashes, passkey list, session rules |
| Sessions | `domain sessions v1` (MAC) | Keyed fingerprints of session and device cookies (the cookie secrets themselves aren't stored) |
| Secrets | `domain secrets v1` | Upload tokens, backup links, the Anthropic, USDA and FatSecret keys |
| Records | `domain records v1` | Records, days and personal settings, once encryption is switched on |
| Photos | `domain photos v1` | Progress photos, once encryption is switched on |
| Backups | `domain backups v1` | Server backups taken while record encryption is on, or sealed later |

All encryption is **AES-256-GCM** from Node's own crypto: authenticated, with a random 96-bit IV for each value. Nothing is a homemade algorithm.

Each Sprint 06 value is also bound to where it belongs through GCM's associated data: `records|item|txn|tx_123`, `records|day|2026-12-01|manual`, `backups|snap|bk_…` and so on. Moving a sealed value into another row makes it fail to open.

## What's encrypted

| Information | Encrypted at rest? | Since |
|---|---|---|
| Provider tokens, calendar addresses, documents, email, drafts, logs | Yes, always | Sprints 03–04 |
| Two-step secret, recovery codes (also scrypt-hashed), passkeys | Yes, always | Sprint 06 |
| Upload tokens, backup links, API keys | Yes, always (plain values sealed at the first start) | Sprint 06 |
| Security log | Yes, always | Sprint 06 |
| Records: every Ash HQ kind plus the Health library | **When you switch on "Encrypt your records"** | Sprint 06 |
| Days: logged and Apple buckets | When switched on | Sprint 06 |
| Personal settings: goals and profile, Ash HQ settings, training plan, grooming, last Apple sync | When switched on | Sprint 06 |
| Progress photos | When switched on | Sprint 06 |
| Server backups | New ones while switched on; older ones when you choose "Encrypt older backups" | Sprint 06 |
| Session list (device labels, coarsened networks, fingerprints) | No: no secrets in it | — |
| Password | Stored as a scrypt hash, not encrypted (it isn't recoverable) | — |
| Downloaded exports | Your choice: readable, or "Encrypted export" with a passphrase (scrypt N=2^16 + AES-256-GCM) | Sprint 06 |
| Off-site copy (Google Sheet, backup link) | No, by design: it's your copy that works without the key. Private groups stay out unless you allow them. | — |

### What stays readable even with record encryption on

So the database can find, sort and count things, these stay readable:
- each row's kind, id and last update time;
- day dates;
- a photo's date, pose and size;
- how many records of each kind exist;
- backup summaries (counts and the date range).

Sealed email search uses keyed word tokens, so the database can see that two messages share a word, but not which word it is.

Ids can carry meaning. For example, a Google event's id includes the connection id.

## What it doesn't protect against

App-level encryption protects a **copy of the database**: a leaked backup, a leaked database address, a disk image. It doesn't protect against anyone who controls the running server or the Railway account, because the server holds TOKEN_KEY in order to work. Protect Railway, Google and GitHub with their own two-step sign-in.

## Turning on record encryption (owner step)

Privacy & security → "Encrypt your records…". It needs TOKEN_KEY set and a fresh "confirm it's you". You tick two boxes: that you have a copy of TOKEN_KEY, and that you understand what stays readable. Then:

1. **Protected backup.** A full backup is taken as things are (plain), marked "kept for good" and never pruned.
2. **Switch on.** Everything written from that moment on is sealed.
3. **Seal and check.** Every plain value is sealed, written, read back, opened and compared with the original. If any comparison fails, that value goes back to plain and is reported. Progress is saved every 50 values.
4. **Verify.** A final scan confirms:
   - every record id that existed before is still there (new ones are fine);
   - nothing is left plain;
   - nothing fails to open.

The run is:
- **Versioned:** the meta `recordSeal` has `v: 1`.
- **Resumable:** an interrupted run is picked up again at the next start, and reads stay correct meanwhile, because both forms are read.
- **Idempotent:** running it again changes nothing.
- **Recoverable:** the protected backup, plus "Decrypt my records", which reverses it the same careful way.

It's tested on a synthetic database with interruption, a wrong key and reversal (`test/s6records.test.js`). The whole test suite also passes with every write sealed:

```
ASH_TEST_SEAL_RECORDS=1 npm test
```

That variable is test-only; it's never set in production.

## If the key is wrong or missing

- Values that won't open are **left exactly as stored**: counted and listed by id on the status page, never deleted or overwritten by the migration.
- Pages show what can be read. They never invent anything to fill the gaps.
- Automatic backups pause, so a backup can't silently leave records out.
- Putting the right TOKEN_KEY back restores everything. Without it, sealed data can't be recovered, which is why a copy of TOKEN_KEY belongs in your password manager. See [RECOVERY_GUIDE.md](RECOVERY_GUIDE.md).

## Key rotation

Not done in Sprint 06, on purpose (you asked that TOKEN_KEY not be rotated). Each sealed record notes the id of the key that sealed it (`__k`), so a future rotation can find what needs moving.
