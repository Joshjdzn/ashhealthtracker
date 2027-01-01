# Migration and restore report (Sprint 09)

Every check ran on scratch stores with invented records, on the file store and (where noted) a scratch Postgres database. Nothing touched production, no real backup was restored anywhere, and no test data was written to the live site.

## What changes in stored data this sprint

| Change | Where | Backwards-compatible? |
|---|---|---|
| `hq.autopilot.levels` (Off, Observe, Propose, Auto per check) | settings (meta `hq`) | Yes. Missing levels use each check's default; Sprint 08's `trust` switches read as Auto. |
| `hq.automation` (pause all, simulate, per-job pause) | settings | Yes. Missing means running and not simulating. |
| `hq.overview.arrange`, `hq.overview.quick` | settings | Yes. Missing means department summaries and the recommended quick actions. |
| New notification categories (travel, money, automation) | notification settings | Yes. They inherit the Ash HQ category's setting until changed. |
| Notification `snoozedUntil` | notification state | Yes. Missing means not snoozed. |
| `leases` table (Postgres) | new table, `create table if not exists` | Additive; nothing existing changes. |
| Meta `job.<id>`, ext collection `jobrun` (sealed) | engine state and run history | New. Not in backups by design (rebuilt; restoring old engine state could mislead). |
| `autolog` entries may come in parts ("part 1 of 3") | records | Same schema; each part undoes independently. |
| Offline itinerary (`localStorage` `ash.offline.v1`) | this browser only | Not server data; never backed up. |

No record kind changed shape, no field was renamed or removed, no encryption key changed, and no data migration runs on start-up.

## Tests

| Test | What it proves |
|---|---|
| `s9migration` 1 | Settings saved before Sprint 09 load with defaults for the new parts and keep every choice. Trusted checks become Auto, untouched ones keep their defaults, and cleaning twice changes nothing. Auto can't be stored for checks that may not act by themselves. |
| `s9migration` 2 | Sequence: a backup taken before Sprint 09; then Sprint 09 settings and a 180-record automation run (360 changes, split into several history entries); then a Sprint 09 backup. The backup holds every history entry and the new settings and leaves out the engine state. Roll back: the records are as they were and the settings load with defaults (Sprint 08 trust still reads as Auto). Forward again: everything returns, and **every restored history entry still undoes**, putting all 180 transactions back. |
| `s9migration` 3 | An export with Sprint 09 settings and split history imports into an empty site. |
| `s8migration` (4) | Still passes: Sprint 07 → 08 upgrades and restores. |
| `backup.test.js` (10) | Still passes on the file store and on Postgres (run one file at a time; two test files sharing one scratch database interfere with each other, which is why they're run sequentially). |
| `ASH_TEST_SEAL_RECORDS=1 npm test` | 718 pass and 8 skip with every write sealed. The skipped test (the headless evidence test) reads the raw data file, which is sealed in that run. |

## Restart and recovery

- A Railway redeploy sends SIGTERM. `server.shutdown()` stops the scheduler and timers, waits for a running job, closes connections and then the store (`s9teardown`).
- A run interrupted by a crash is recorded as interrupted and retried on the next start. Its lease expires by time (`s9jobs`).
- Restarting on the same storage keeps every day, record and setting (`backup.test.js`, "an update … keeps every day").

## The owner's activation

None needed. Deploying this branch upgrades settings as they're read (nothing is rewritten until the owner saves a setting). Existing accounts, sign-in, two-step sign-in, passkeys, encryption keys, Google connections and backups are untouched. See `OWNER_SETUP.md` → Sprint 09 for optional steps.
