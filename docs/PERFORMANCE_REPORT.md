# Performance and reliability audit (Sprint 09)

All figures were measured in the development container on **invented data**. There are no real records, and none of this was run on production. Scripts: `perf9.mjs` (server), `cperf9.mjs` (browser) and `prof9.mjs` (CPU profile) in the sprint scratch area; their output is in the review archive under `evidence/performance/`.

## The data set

| What | How many |
|---|---|
| Transactions | 20,000 over two years, 200 merchants, 80% categorised by hand |
| Tasks / events | 3,000 / 4,000 |
| Bills and subscriptions | 60, with price history |
| People, trips, reservations, accounts | 120, 30, 150, 6 |
| Health days | 730 (weight, steps) |
| **Records in all** | **27,366** |

## Server

| Measure | File store | Postgres (scratch) |
|---|---|---|
| Load 27,366 records (atomic batches of 1,000) | 0.6 s | 2.8 s |
| 730 health days, one write each | **26.1 s** | 0.18 s |
| `GET /api/state`, warm | 211–236 ms, 5.6 MB | 214–262 ms, 5.6 MB |
| `GET /api/state` as a browser gets it (gzip, new) | 174 ms, **394 KB** | 184 ms, **389 KB** |
| Autopilot: every check over every record | 264 ms, 71 findings | 297 ms |
| Automation run with Categorise on Auto (first run) | 442 ms: **one** atomic write of 731 rows (726 transactions, 5 history entries) | 481 ms, same |
| The same run again (nothing new) | 412 ms, **no record writes** | 262 ms, none |
| 20 scheduler ticks with nothing due | 1 ms, **no writes** | 14 ms, none |
| Proposals for the Autopilot page | 235 ms, 29 KB | 235 ms |
| Server memory (RSS / heap) | 316 MB / 158 MB | 283 MB / 96 MB |

Each run also writes its own state (three small meta writes) and one history row (`jobrun`, sealed). Runs that are quiet and automatic keep no history row.

## Browser (Chromium; sign-in to a drawn page, then the median of three redraws)

| Page | Desktop before | Desktop after | Phone width, CPU 4× slower, before | after |
|---|---|---|---|---|
| Sign-in → drawn Overview | 3,596 ms | **1,730 ms** | 5,502 ms | 5,139 ms |
| Overview | 300 | 216 | 1,310 | 1,019 |
| Transactions | 163 | 130 | 740 | 594 |
| Cash flow | 182 | 145 | 879 | 719 |
| Wealth | 160 | 134 | 725 | 595 |
| Calendar | 238 | 159 | 832 | 712 |
| Tasks | 175 | 124 | 699 | 516 |
| Travel | 124 | 95 | 636 | 505 |
| Goals | 115 | 92 | 611 | 467 |
| Autopilot | 123 | 94 | 597 | 479 |

"Phone width, CPU 4× slower" is Chromium's CPU throttling at 390 px. It is a rough stand-in, not a measurement on an iPhone. The sample-data smoke run (`npm run smoke`) shows a 27–30 ms median draw at every width.

## What was found and fixed

1. **Big automation runs lost part of their history (a bug).** A history entry holds up to 300 field changes, but a run categorising 726 transactions made 1,452. The entry was silently cut short, so Undo restored only part of the run. Now a big batch is split into entries that fit, a record's changes are never split between two entries, and everything is written in the same atomic write. Tests: `s9jobs` ("a big batch is kept whole", which undoes 400 records) and `s9migration` (the split history survives a restore and still undoes).
2. **The state read was 5.6 MB uncompressed.** It is now gzip-compressed for browsers that accept it, as are the page's own scripts and styles: 394 KB on the wire, 14× smaller. Other API answers stay uncompressed, because they can contain what was asked (a search term), and mixing request text with private data under compression is the pattern behind BREACH-style attacks. Test: `s9perf`.
3. **Calendar lookups did date arithmetic on every event.** `eventsBetween` worked out recurrence occurrences for every event on every call, even one-off events months away. One-off events outside the window are now ruled out by comparing date text first. Profile samples per Overview draw fell from 9,317 to 6,592, and sign-in to a drawn Overview went from 3.6 s to 1.7 s on desktop.

## What's left (measured, not fixed)

- **File store writes.** Each write rewrites the whole data file, so 730 sequential day writes took 26 seconds at 5.8 MB. Production runs on Postgres (0.18 s for the same). The file store is for local use, and this is noted in `server/db.mjs`'s header.
- **The Overview still recomputes money checks on every draw.** Duplicate detection, recurring-charge detection and reconciliation run over 20,000 transactions for "Needs you", about 15% of the remaining profile. Caching them safely needs change tracking per list. That's the next step if a real data set gets this large.
- **The state read sends every record.** It's fine at 27k records (394 KB compressed). Far beyond that, a paged or incremental sync would be needed.
- **A throttled phone draws the Overview in about 1 s** on this data set (sample data: about 30 ms). There is no real-device measurement.

## Reliability checks (tests)

| Concern | Evidence |
|---|---|
| Repeated automation | A second run with nothing new makes no record writes (above); applied changes are never re-applied, even after Undo (`s9jobs`). |
| Several workers or tabs | 10 concurrent lease attempts give one winner; two engines produce one run (`s9jobs`, file and Postgres). |
| Interrupted runs | A run left "running" by a crash is recovered and retried (`s9jobs`). |
| Write failures | A failed atomic write leaves nothing half-applied, then the retry succeeds (`s9jobs`: `failWrite`). |
| Restarts | `server.shutdown()` waits for running work, stops timers, closes connections and then the store (`s9teardown`). |
| Session expiry mid-edit | The change is kept and "Sign in again" is offered, then it's sent (`s9pwa` and a browser check). |
| Lost connection | Changes wait, the page says "Offline", and they're sent when the connection is back (browser check). |
| No browser open | A real server process runs the scheduled job alone (`evidence/HEADLESS_SCHEDULER_EVIDENCE.txt`, `s9jobs`). |
