# Background automation (Sprint 09)

Ash HQ's automation now runs **on the server**, on the same Railway service, with no new services. It runs whether or not a browser is open. Sprint 08's Autopilot ran in the browser tab, which the independent review flagged; that runner is gone. The Autopilot page now shows what the server did and lets you act on it.

## Pieces

| File | What it does |
|---|---|
| `server/jobs.mjs` | The engine: `createJobs({ store, now, settings, holder, tickMs, leaseMs, log })`, plus `register`, `run`, `tick`, `trigger`, `start`, `stop`, `status`, `history`, `recover`, `onFailure`. |
| `server/autopilotsvc.mjs` | The Autopilot job: `serverProposals`, `mailBookings`, `applyOps` (atomic, split history), `undoLog` (atomic), `appliedKeys`, `autopilotJob`. |
| `server/db.mjs` | `putItems(entries)`: all or nothing (a Postgres transaction; on the file store, one write with an in-memory rollback). Also `lease`, `releaseLease`, `leaseInfo` (one SQL statement on Postgres; in memory on the file store). |
| `server/notify-ap.mjs` | Turns findings into notifications (`apAlerts`) and raises one alert after three failures in a row (`jobFailureAlert`). |
| `js/hq/autopilot.js` | The checks (pure, tested): `DETECTORS`, `levelOf`, `safeOps`, `planRun`, `logOps`, `undoPatches`. |
| `js/hq/autopilotview.js` | The page: engine status, levels, runs and changes, review, apply and undo (real data through the server; sample data in the tab only). |

## How a run happens

1. **Schedule.** Every `ASH_JOB_TICK_MS` (30 s by default) the engine takes the scheduler lease `jobs:scheduler`. Only one worker holds it, so several processes never double-schedule. It then runs whichever jobs are due. Autopilot is due every 30 minutes.
2. **After a sync.** When Gmail, Calendar, SimpleFIN or an ICS feed finishes syncing, `jobs.trigger("sync")` runs jobs marked `afterSync`. Several syncs close together are combined into one run (debounced).
3. **One at a time.** Each run takes the job's lease `job:<id>`. A second attempt at the same time, from another worker, tab or manual press, answers "busy" and does nothing.
4. **Work.** The job computes the findings and applies only the changes for checks set to **Auto**, only fields in `SAFE_FIELDS`, and only changes never applied before (`appliedKeys`, which counts undone ones too). Records and their history entries are written together in one `putItems`. A record you changed after the job read it is skipped and left as you have it.
5. **Record.** State goes to meta `job.<id>`: runs, failures, last run, last success, next run, last summary and last error. History goes to the sealed ext collection `jobrun`. Manual runs, dry runs, runs that made changes and runs that failed are kept; quiet automatic runs aren't.
6. **Notify.** Findings due now or soon go through the notification rules: priority, quiet hours, dedupe and discreet titles. Three or more in a category are combined into one notification.

## Controls (Autopilot page, stored in `hq.automation`)

| Control | Effect |
|---|---|
| Pause all / pause one job | Nothing runs on schedule or after syncs. Manual runs still work and say so. |
| Simulate | Runs compute and record what they *would* change, and change nothing. |
| Dry run (button) | One run that changes nothing and lists what it would do. |
| Run now | A manual run. It still respects leases, levels and safe fields. |
| Levels per check | Off, Observe (shown, no actions offered), Propose (you approve each change) or Auto (applied by itself). **Auto is only possible for the three reversible, internal checks** (categorise, subscription charge links and trip expense links). Turning one to Auto needs a recent sign-in and a confirmation. Sprint 08's "trusted" switches read as Auto. |
| Undo | Each history entry undoes atomically. A field goes back only where it still holds Autopilot's value; anything you changed since is left alone. |

## Failure and recovery

- **Retries with backoff.** After a failure the next try waits 1 minute, then 2, 4 and so on, up to 60 minutes. A success resets it.
- **Interrupted runs.** On start-up, a run still marked "running" (the process died mid-run) is recorded as interrupted and retried. Its lease expires by time, so a dead holder never blocks the job.
- **Write failures.** The atomic write means a failure leaves records and history as they were. The run is recorded as failed and retried.
- **Alerts.** Three failures in a row raise one system notification naming the job and the error (no record contents).
- **Shutdown.** `server.shutdown()` (SIGTERM on Railway) stops the timers, waits for a running job, closes connections and then the store.

## What Autopilot never does

It doesn't send, pay, book, cancel, buy, trade, transfer or invite. It changes only `SAFE_FIELDS` (transaction category, catBy, billId, tripId, dupOf, kind = transfer or payment, toAccountId), never amounts, dates or text. It doesn't create or delete records. Emails are read only for booking confirmations (Travel category, last 60 days), and the result is a proposal that opens the email.

## Tested

`test/s9jobs.test.js` (13 tests on the file store; with `TEST_DATABASE_URL` the lease and engine tests also run against Postgres, 15 in all):
- atomic `putItems` under a simulated write failure;
- 10 concurrent lease attempts with exactly one winner, and lease takeover after expiry;
- two engines on one store produce one run;
- a manual run while busy;
- backoff, interrupted-run recovery, pause and simulate;
- sync triggers combined into one run;
- `applyOps` and `undoLog` atomic under `failWrite`;
- records changed since the job looked are skipped;
- the whole server API: dry run, Auto, Undo, no re-apply, history;
- approve with a pick; a write failure, then a retry;
- a big batch split into entries, all undone;
- **evidence**: a real `node server.mjs` process with `ASH_JOBS=1` categorises a transaction with no browser and no request.

`test/s9security.test.js`: Auto needs a recent sign-in, the routes need a session and refuse other sites, and forged duplicate pairs are refused. `test/s9migration.test.js`: settings from before Sprint 09, and backups and restores of split history.

## Evidence that it runs without a browser

`evidence/HEADLESS_SCHEDULER_EVIDENCE.txt` in the archive records the following:
1. A real server started, created its data file and stopped.
2. Invented transactions were added, with categorise set to Auto.
3. The server started again with the scheduler on and nothing connected to it.
4. Seven seconds later the data file showed the transaction categorised, one undoable history entry, the job state (`runs: 1, failures: 0`) and one sealed run-history row.

## Settings

| Variable | Default | Meaning |
|---|---|---|
| `ASH_JOBS` | on (off while tests run) | `0` turns the scheduler off for this process. Manual runs still work. |
| `ASH_JOB_TICK_MS` | 30000 | How often the scheduler looks for due jobs. |
