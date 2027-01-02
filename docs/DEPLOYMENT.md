# Deployment

How a requested change reaches production, what has to pass first, and what happens when something fails. This is
the permanent release policy (the owner's brief: `docs/queue/01_PERMANENT_DEPLOY_BACKUP_POLICY.md`). Backups are in
`docs/AUTOMATED_BACKUPS.md`; recovery in `docs/DISASTER_RECOVERY.md`.

## The short version

Railway deploys the branch `claude/trusting-bardeen-kysq1o` whenever it changes. Nothing reaches it unless the
release checks pass, and Railway itself refuses to start a new version unless a fresh backup was taken and verified
and the new version's migrations were rehearsed on a copy. After the new version starts, it checks that every record
is still there, and the release confirms production is serving the new commit.

```
change ──► npm run release
            ├─ git: deploy branch, everything committed
            ├─ syntax: every .js/.mjs parses            (there is no build step or type checker: plain ES modules)
            ├─ secrets: no keys, tokens, .env, data, backups or private words in git
            ├─ tests: full suite, then again with every write sealed
            ├─ browser: smoke test of every page, desktop and phone, both themes
            ├─ dependencies: no high or critical vulnerability in production packages
            └─ push (with retries)
                  │
                  ├─► GitHub Actions: the same checks, plus the Postgres tests (.github/workflows/ci.yml)
                  ▼
           Railway builds, then runs the deploy gate (scripts/predeploy.mjs) before switching over
            ├─ database reachable; TOKEN_KEY still opens the vault
            ├─ integrity check
            ├─ backup taken (pinned 90 days; kept for good before a data-format change) and verified
            ├─ the new version reads every record
            └─ migrations rehearsed on an isolated copy of that backup: nothing lost, still readable
                  │  any failure: the deployment fails, the running version keeps serving, the owner is notified
                  ▼
           New version starts
            ├─ backup when it starts (if anything changed), verified 20 s later
            ├─ migrations, then "After an update": every record, day and setting still there (alert if not)
            └─ /healthz answers; /healthz/version is the new commit ──► release confirmed
```

## Releasing

```
npm run release:check     # every check; nothing pushed
npm run release           # every check, push, wait for Railway, confirm the new commit is live
```

`scripts/release.mjs` stops at the first failed check and pushes nothing. It reports a check it couldn't run (no
Playwright, the vulnerability database unreachable) as **not run**, never as passed, and a release as confirmed only
when production answered with the new commit. Exit codes: 0 passed (and for a release, confirmed live), 1 a check
failed, 2 pushed but the deploy wasn't confirmed; the message says what to look at.

The secret scan prints where a finding is and what kind, never the value. An invented fixture that looks like a secret
carries `release-scan: synthetic` on its line. Real names or addresses that must never be committed go in
`.release-private` (one per line; git ignores the file).

Watching the deploy uses GitHub's deployment statuses (Railway posts them) through `gh`; the live check uses the
deployment's public address or `ASH_PUBLIC_URL`. The address is never written into the repository.

## Standing authorization

The owner has authorized automatic deployment of the updates they request, provided every mandatory check passes.
Routine deployments need no approval. Stop and ask the owner only when:

- personal authentication is required (signing in, a passkey, a provider's consent screen);
- it would cost money (a paid service, a higher plan, paid storage);
- an operation is irreversible (deleting production data, changing or rotating keys, replacing a store);
- a significant security risk is found;
- data preservation can't be verified (a gate check fails or can't run);
- a consequential personal or financial decision is involved.

The authorization covers deploying code. It never covers financial transactions, external communications,
calendar invitations, purchases or any other consequential action inside the application.

## The gates, and what each protects

| Gate | Where | Blocks |
|---|---|---|
| Syntax, tests, sealed tests, smoke, secrets, dependencies | `scripts/release.mjs`, CI | a broken or leaking change from being pushed |
| Vault canary | deploy gate | a deploy with a changed or missing `TOKEN_KEY` (would make sealed data unreadable) |
| Integrity | deploy gate | deploying onto damaged data or backups |
| Verified backup | deploy gate | any deploy without a restorable copy from minutes earlier |
| Readability | deploy gate | a version that can't read what's stored |
| Migration rehearsal | deploy gate (`server/migrations.mjs`) | a migration that loses records or days, breaks the data, or rewrites records without raising `DATA_FORMAT` |
| After an update | start-up (`postMigrationCheck`) | nothing (it's too late to block): it alerts and points at the start-up backup |
| Live check | `scripts/release.mjs` | calling a release done when production isn't serving it |

## Writing a migration

Every change that rewrites stored data is a step in `MIGRATIONS` (`server/migrations.mjs`): give it an id and a note,
make it idempotent (it runs at every start), raise `DATA_FORMAT` in `server/backup.mjs`, and test it. Raising the
format makes the gate keep its backup as a pre-migration copy, kept for good; without it the rehearsal refuses a
migration that changes records. Never delete stored data in a migration: move it, or leave it and stop reading it.

## When something fails

- **A release check fails:** nothing was pushed. Fix the cause. Never skip, weaken or delete a test to get through.
- **CI fails after a push:** fix it in the next change. If Railway's "Wait for CI" is on, that deploy didn't happen.
- **The deploy gate blocks a deploy:** production is unchanged. Settings → Security & data → Data protection →
  History says which step failed. Investigate and fix; the override (`ASH_PREDEPLOY_GATE=off`, then remove it) is only
  for a fault in the gate itself, and still takes and checks the backup.
- **"After an update" reports missing data:** nothing was changed back. Roll the code back in Railway (the previous
  deployment → Redeploy), then restore the backup taken when the faulty version started with "keep newer"
  (Data protection → Restore). See `docs/DISASTER_RECOVERY.md`.
- **The live check fails:** see the deployment log in Railway; the previous version keeps serving until a new one is
  healthy (`/healthz`).

Production data is never overwritten or restored automatically, by any step. Restores need the owner's confirmation
word (`RESTORE` / `REPLACE`).

## Isolation

Anything that runs on a copy of production data, the gate's migration rehearsal and recovery rehearsals included,
runs on a temporary store with no server, jobs or network. A whole restored copy is started with `ASH_ISOLATED=1`:
no outside requests, no schedules, a banner on every page (`server/isolation.mjs`). Test data is never restored over
production, and development fixtures never touch it.

Ash HQ stays separate from Specular HQ: separate repository, database, deployment and sign-in. The Ecosystem Bridge
shares only what the owner enables, starting with nothing; backups and their contents never cross it.

## One-time setup

Listed in `docs/OWNER_ACTIONS.md` ("Release policy: one-time setup"). Nothing in the pipeline needs the owner after
that.
