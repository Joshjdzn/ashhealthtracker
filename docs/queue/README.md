# Development queue

The owner's briefs, saved verbatim so none of their requirements depend on a conversation. Each is worked through in order, autonomously, under the permanent deployment and backup policy (01). Real people's names are replaced with invented ones (Sam, Alex, Jordan); nothing else is changed. Progress for each step is recorded in `DEVELOPMENT_PROGRESS.md`.

| # | Brief | Status |
|---|---|---|
| — | Skincare & Grooming update (urgent, done ahead of the queue at the owner's request) | Done: `docs/GROOMING.md` |
| 1 | [Permanent deployment and automated backup policy](01_PERMANENT_DEPLOY_BACKUP_POLICY.md) | Done (in force for every step after it: `docs/DEPLOYMENT.md`) |
| 2 | [Wealth & Time master sprint](02_MASTER_WEALTH_TIME.md), which includes [Loans & Receivables](02d_LOANS_RECEIVABLES.md), [Subscriptions](02e_SUBSCRIPTIONS.md) and the Venmo import addenda ([history](02b_VENMO_HISTORICAL_IMPORT.md), [export formats](02c_VENMO_EXPORT_FORMATS.md)). [The first lending brief](02a_LENDING_FIRST_BRIEF_SUPERSEDED.md) was superseded by 02d and is kept for its requirements. | Next |
| 3 | [Voice Memory and universal capture](03_VOICE_MEMORY.md) | Queued |
| 4 | [Health & Fitness 2.0](04_HEALTH_FITNESS_2.md) | Queued |
| 5 | [Ash HQ 3.0: Life Intelligence](05_ASH_HQ_3.md), with its ten department overhauls | Queued |
| 6 | [Ash HQ 4.0: final consolidation](06_ASH_HQ_4.md) | Queued, always last |

Standing rules that apply to every step, whatever its brief says:

- **Voice input listens until the owner presses Stop** (`js/hq/listen.js`). No feature may stop listening on its own.
- **Every step ships through the release policy** (`npm run release`; `docs/DEPLOYMENT.md`): a data-rewriting change is a
  migration in `server/migrations.mjs` with `DATA_FORMAT` raised, and new persistent data joins the backups.
- The rules in `CLAUDE.md` (data integrity, privacy, backups, security, design) outrank a brief where they differ.
