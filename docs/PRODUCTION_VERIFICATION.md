# Production verification (Sprint 12 §8)

## What was verified from here
Railway's GitHub integration records every deployment of `claude/trusting-bardeen-kysq1o` (GitHub API,
`repos/joshjrath/ashhealthtracker/deployments`, environment "mellow-mindfulness / production"):

| Commit | Deployment | State | When (UTC) |
|---|---|---|---|
| `d6fa213` | 9015655463 | success, later inactive (superseded) | 2027-01-02 01:27 |
| `5b82866` | 9017076447 | success, later inactive (superseded) | 2027-01-02 03:22 |
| `97db3fd` | 9017677397 | **success** (the live one at the time of checking) | 2027-01-02 04:13 |

So production was **not** still on `d6fa213`: Railway built and started `97db3fd` (Sprint 12 A–C). Later commits in
this sprint deploy the same way when pushed; their state is on the same API, and the Deployment check page shows the
commit the server is actually running.

"Success" is Railway's own deployment state: the image built and the service started. It is not, by itself, proof
that the database, sign-in, jobs or connections are healthy.

## What could not be verified from here
This sandbox can't open the production site (its address isn't reachable from here, and no production credentials
were used, by design). So these were **not** checked against production: startup logs, database connectivity,
existing records, connections, encryption configuration, sign-in and two-step, background jobs, backups, restore
compatibility, Google and SimpleFIN.

## How to check them (about two minutes)
1. Sign in to Ash HQ and open **Deployment check** (⌘K → "deployment", or `#/deploycheck`).
2. Compare **Version** with the latest commit on the branch (GitHub, or `git log -1` locally).
3. **Database answers** should be Postgres and persistent; **records readable** should match what you expect, with
   "every kind could be read". A non-zero "couldn't be read" means encryption keys don't match: stop and don't change keys.
4. **Sign-in:** a password set; two-step on if you use it; your passkeys counted.
5. **Encryption:** the key kept outside the database (TOKEN_KEY set in Railway); if records are encrypted at rest,
   "sealed values that couldn't be opened" must be 0.
6. **Backups:** last backup within two cycles. **Jobs:** running, none failing.
7. **Connections:** each account's "last worked" is recent. A reconnect request shows in red.
8. Railway → the service → Deployments shows the same commit as step 2.

## Migration safety in this sprint
Every Sprint 12 change is additive: new settings (`hq.weather`, `hq.radar`) default to off or empty and are filled by
`cleanHQ` when missing; `bizmetric.from` carries older `source` text over when read (`legacy` hook); new meta keys
(`eco.sync.*`, `eco.snapm.*`, `eco.signing.*`, `eco.nonces.*`) are created on first use; no table, column or key was
removed, renamed or rewritten, and no encryption key changed. A fresh backup is taken at every start
("Before update <commit> started"), so the pre-update state is restorable from Settings → Backups.
