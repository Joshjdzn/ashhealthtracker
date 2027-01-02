# Ecosystem Bridge v1: handoff for Specular HQ and Entertainment OS

*For the Claude projects building Specular HQ and Entertainment OS. It stands alone: you don't need Ash HQ's code. The machine-readable contract (OpenAPI, JSON Schemas, fixtures) comes with this document in `ecosystem/` (in Ash HQ's repository: `docs/ecosystem/`).*

## Sprint 12 update: what Ash HQ found, and what it now speaks

- **Specular** already implements a bridge of its own: `specular-bridge/provisional-1` (`Joshjdzn/ashspecular`, `src/ecosystem/`, commit `7f59551`). It uses signed push messages instead of Ash HQ's pull feed. **Ash HQ now speaks it as well** (`server/ecoadapt.mjs`, `js/hq/ecoadapt.js`): Specular doesn't need to change anything to receive Ash HQ's availability.
  - This was tested against Specular's real code, locally, on a scratch database (`docs/ECOSYSTEM_COMPATIBILITY_REPORT.md`).
  - For the Specular project, to finish its side:
    1. Build its outbound sender. Ash HQ already accepts signed messages at `POST /bridge/v1/specular-hq/inbound`, with a secret Ash HQ issues (Ecosystem → Specular → step 3 → "Let Specular send to Ash HQ").
    2. Add `revision` to outbound envelopes.
    3. Define a currency representation for `finance.summary` (Ash HQ proposes integer minor units plus an ISO code).
- **Entertainment OS:** no bridge code was found in the repositories this account can reach. Everything below still applies. If it adopts a contract of its own, send a sanitized copy and Ash HQ will add an adapter, as it did for Specular.
- Contract clarifications made in Sprint 12 (`docs/ECOSYSTEM_BRIDGE_SPEC.md`):
  - snapshots are keyset-paged over current state;
  - read one incremental page after a snapshot;
  - keep snapshot membership durably, and delete only after a complete, valid snapshot;
  - fence syncs on your own settings;
  - bind keys to their origin.

## What this is

The owner runs three separate websites: **Ash HQ** (personal life), **Specular HQ** (business and workflow) and **Entertainment OS** (entertainment tracking and discovery). They should work together without being merged. Ecosystem Bridge v1 is the shared contract:

- Each app keeps its **own database, authoritative records, sign-in, encryption and backups**, and keeps working when the others are down.
- Apps talk only through **versioned HTTPS APIs**, with **scoped, revocable keys**, one per reading app and per direction.
- **The app the data comes from decides what leaves it**, from its owner's choices, at request time. Everything starts **off**.
- No fourth service, no shared database, no shared login or session cookie. **Never republish** data you received from another app (no loops).

Ash HQ's side is built and tested against mock versions of your apps. Nothing is live until your app implements this and the owner connects the two.

## Application ids

`ash-hq`, `specular-hq`, `entertainment-os`. Use them exactly: in `capabilities.app`, in every envelope's `source`, and in category tables.

## What you need to build

### A. As a source (so Ash HQ can read from you)

Three `GET` endpoints, HTTPS only, authenticated by `Authorization: Bearer <key you issued to the reader>`:

| Endpoint | Response |
|---|---|
| `/api/ecosystem/v1/capabilities` | `{ "contract": "ecosystem-bridge/1", "app": "<your id>", "name": "...", "versions": [1], "schemaVersion": 1, "offers": [categories THIS caller may read now], "accepts": [categories your owner chose to receive from this caller], "endpoints": {...}, "limits": { "maxPage": 200, "ratePerMinute": 120, "retainDays": 90 }, "serverTime": "..." }` |
| `/api/ecosystem/v1/changes?since=<cursor>&limit=<1-200>` | `{ "contract": "ecosystem-bridge/1", "app": "<your id>", "schemaVersion": 1, "events": [envelope…], "next": "<cursor>", "more": false, "serverTime": "..." }`, optionally with `"resync": true` or `"snapshot": true` |
| `/api/ecosystem/v1/health` | `{ "contract": "ecosystem-bridge/1", "app": "<your id>", "ok": true }` |

Rules:
1. **Keys:** issue one per reading app from your own settings page. Show it once. Store only a keyed hash (HMAC) and compare in constant time. Support expiry, rotation with an overlap and immediate revocation. `401` for a missing, unknown, revoked or expired key. Rate-limit per key (`429` with `Retry-After`). Never accept keys in URLs, and never log them.
2. **Permissions at request time:** `offers` and the events you return come from what your owner has shared with **that caller** right now. Ignore anything the caller asks for beyond that.
3. **Cursors:** give each event a position in your feed and return the last one as `next`. `since=0` returns a **snapshot** of everything the caller may read now (paged; mark `snapshot: true`), then continues incrementally. If `since` is older than what you retain, return `{ "events": [], "next": "0", "more": true, "resync": true }`.
4. **Advance past hidden events:** the cursor moves past events the caller isn't allowed to see, without revealing them.
5. **Revisions:** each record has a `rev` that strictly increases with every change. Deletions are **tombstones** (`"op": "delete"`, `"payload": null`, a higher `rev`).
6. **Sharing changes:** when your owner newly shares a category, emit its current records as new events (new cursors). When they unshare one, emit tombstones for what the reader holds, and deliver those even though the category is no longer shared.
7. **Payloads from allow-lists:** build each payload from the schema's fields only. Don't filter a full record. No extra fields (they're refused).

### B. As a receiver (to read what Ash HQ shares with you)

Pull Ash HQ's `changes` with the key Ash HQ issued to you (the owner copies it from Ash HQ → Ecosystem → Keys into your settings). Then:
1. Call `capabilities`. Check `contract`, `app === "ash-hq"`, and a common version.
2. Page through `changes` from your stored cursor. Validate every envelope against the schema and category table, and refuse invalid ones.
3. Ignore events whose `eventId` you've already seen, and events whose `rev` isn't newer than what you hold. A tombstone deletes your copy but keeps its `rev`.
4. Save each page's records **and the new cursor in one transaction**.
5. On `resync: true`, start over from `since=0`, and after the snapshot delete copies it didn't include.
6. Back off on failures (for example 1, 2, 4 … 60 minutes) and honour `Retry-After`. Keep what you have when Ash HQ is unreachable, shown as last known.
7. Keep received records **apart from your own**, read-only and labelled "from Ash HQ". Never send them on to another app.

## The envelope

```json
{
  "schema": "ecosystem-bridge/1",
  "source": "specular-hq",
  "eventId": "specular-hq.00001234",
  "recordId": "dl_8f2a",
  "type": "deadline",
  "category": "business.deadlines",
  "rev": 3,
  "op": "update",
  "at": "2027-01-05T10:00:00Z",
  "cursor": "00001234",
  "payload": { "title": "Campaign cut due", "due": "2027-01-14", "dueTime": "17:00", "tz": "America/New_York", "project": "Spring campaign", "priority": "high", "status": "open", "url": "https://specular.example.com/p/1" }
}
```

- `eventId`: unique per change, 6–120 characters from `[A-Za-z0-9_.:-]`. `recordId`: your stable id (never reused). `cursor`: 1–120 characters from the same set.
- `op`: `create`, `update` or `delete`. `at`: ISO 8601 with `Z` or an offset.
- **Units:** instants ISO 8601 with a zone; dates `YYYY-MM-DD` (real dates); times `HH:MM` with an IANA `tz` where it matters; months `YYYY-MM`; durations in whole minutes; money as `amountMinor` (integer cents) plus `currency` (ISO 4217), never floats. Links are `https://` deep links into your own app.

## Categories

Each category has one direction. Payload fields (required ones in **bold**; the rest optional). Exact schemas are in `ecosystem/schemas/payloads/`.

### Specular HQ → Ash HQ (build these as a source)

| Category | type | Payload | What Ash HQ does with it |
|---|---|---|---|
| `business.deadlines` | deadline | **title**, **due**, dueTime, tz, project, priority (low/medium/high/urgent), status (open/done/cancelled), url | Calendar layer, planning, briefings, overcommitment checks |
| `business.meetings` | meeting | **title**, **start**, **end**, allDay, tz, project, status (confirmed/tentative/cancelled), url | Calendar layer, time planning, travel preparation |
| `business.workload` | workload | **weekStart**, **plannedMinutes**, capacityMinutes, openTasks, label | Work-life balance, weekly planning |
| `business.tasks` | task | **title**, **status**, due, priority, estimateMin, project, url | Shown read-only (only tasks assigned to the owner) |
| `business.production` | production | **title**, **date**, kind, note (≤500), url | Calendar, travel preparation |
| `business.forecast` | forecast | **weekStart**, **forecastMinutes**, confidence | Planning, overcommitment |
| `business.metrics` | metric | **name**, **period**, **value**, **unit**, note | Overview and reviews (only metrics the owner picks in Specular HQ) |
| `business.revenue` | revenue | **period** (YYYY-MM), **amountMinor**, **currency**, note | Financial summaries, labelled business |
| `business.income` | income | **date**, **amountMinor**, **currency**, **kind** (distribution/salary/reimbursement/other), **status** (expected/paid), note | Expected income in Wealth, kept apart from bank transactions |
| `business.alerts` | alert | **title**, **severity** (info/warning/critical), **at**, url | Action Center |
| `business.commitments` | commitment | **title**, **date**, time, durationMin, tz, url | Calendar, briefings |
| `business.availability` | availreq | **title**, **start**, **end**, required | Planning, travel preparation |

### Entertainment OS → Ash HQ (build these as a source)

| Category | type | Payload | Use |
|---|---|---|---|
| `entertainment.activity` | activity | **kind** (watch/game/read/listen), **title**, **start**, **minutes**, completed, url | Leisure time, weekly reviews |
| `entertainment.time` | enttime | **date**, **minutes**, kind | Life balance, the 168-hour week |
| `entertainment.releases` | release | **title**, **date**, **kind** (movie/show/season/episode/game/book/album/podcast/other), franchise, url | Leisure planning, Opportunity Radar |
| `entertainment.active` | series | **title**, **kind**, progress, nextDate, url | Leisure planning |
| `entertainment.planned` | planned | **title**, **kind**, date, minutes, url | Scheduling into free time |
| `entertainment.genres` | genre | **name**, weight (0–1) | Interests |
| `entertainment.watchlists` | watchlist | **title**, **kind**, addedAt, url | Leisure planning |
| `entertainment.completed` | completed | **title**, **kind**, **completedAt**, rating (0–10), url | Personal memory, annual retrospectives |
| `entertainment.interests` | interest | **name** | Interests |
| `entertainment.goals` | entgoal | **title**, **target**, **unit**, **period** (week/month/year), progress | Goals |

Entertainment OS stays the authority for detailed tracking, ratings and discovery. Ash HQ keeps summaries for personal context.

### Ash HQ → Specular HQ (read these as a receiver)

Availability only. Ash HQ never sends titles, reasons, places, people, notes, amounts, health, journals or documents.

| Category | type | Payload |
|---|---|---|
| `personal.availability` | busy | **start**, **end**, allDay |
| `personal.unavailable` | unavailable | **startDate**, **endDate** |
| `personal.travel` | travelrestrict | **startDate**, **endDate**, **availability** (none/limited) |
| `personal.vacation` | vacation | **startDate**, **endDate** |
| `personal.workprefs` | schedprefs | **workdays** (0=Sun…6), workStart, workEnd, tz |
| `personal.capacity` | capacity | **weekStart**, **availableMinutes** |

Specular HQ team members must never see anything from Ash HQ beyond what the owner chose, and never the owner's personal records. Show received availability as "busy" or "away", without reasons.

### Ash HQ → Entertainment OS (read these as a receiver)

| Category | type | Payload |
|---|---|---|
| `personal.leisure` | leisure | **start**, **end** (free windows, next 14 days) |
| `personal.entwindows` | entwindow | **weekday**, **start**, **end** |
| `personal.interests` | interest | **name** |
| `personal.entgoals` | entgoal | **title**, **target**, **unit**, **period**, progress |
| `personal.socialplans` | socialplan | **title** (generic, e.g. "Movie night"; no names), **date**, time, durationMin |
| `personal.entprefs` | schedprefs | **workdays**, workStart, workEnd, tz |

### Specular HQ ↔ Entertainment OS (between your two apps)

Use the same contract. Reserved category names: `media.franchise` (franchise research), `media.trends` (entertainment trends), `media.releases` (relevant release calendars), `media.priorities` (approved content research priorities), `media.metadata` (shared public franchise metadata). Keep them to public, aggregate or owner-approved research. **The owner's private viewing, gaming and reading history must never flow to Specular HQ as business intelligence.** If you add categories, prefix them `media.` and tell the owner, so Ash HQ's table can list them as known (Ash HQ ignores categories it doesn't know).

## Compatibility requirements

- Speak `ecosystem-bridge/1`: exact field names, the envelope rules, units, and `additionalProperties: false` payloads.
- Accept every valid fixture and refuse every invalid one in `ecosystem/fixtures/` (`valid-page.json`, `valid-entertainment-page.json`, `valid-ash-hq-page.json`, `tombstone.json`, `resync-page.json`, `invalid-events.json`, where each invalid event says why it must be refused).
- If your contract needs to differ, **don't silently diverge**: tell the owner, and Ash HQ will add an explicit adapter or a v2 served alongside v1.

## Integration tests to write on your side

1. No key / wrong key / revoked / expired → 401 on all three endpoints.
2. Nothing shared → `offers: []`, no events. Share a category → its current records arrive as new events. Unshare → tombstones are delivered.
3. Paging with `limit=3` returns every event exactly once, with no gaps.
4. `since=0` gives a snapshot. A cursor older than your retention gives `resync: true`.
5. 121 requests in a minute → 429 with `Retry-After`.
6. Payloads contain only schema fields. Nothing private or team-internal appears (test with realistic records).
7. As a receiver of Ash HQ's feed: the same event twice changes nothing; an older `rev` after a newer one is ignored; a tombstone deletes; a failure on page 2 keeps page 1 and its cursor, and the next run resumes; `resync` restarts from a snapshot and removes what's gone; events claiming `source` = your own app are ignored.
8. Run the fixtures through your validator.

## Ash HQ's contract check (Sprint 11)

Once the owner has entered your address and key, **Ecosystem → your app → Contract check** reads from your app, step by step, and changes nothing. Each step ends as passed, failed, warning or not tested, with the reason. Your app is never described as compatible unless the check has run, and a run against a test double is labelled as not live.

| Step | What Ash HQ does | Passes when |
|---|---|---|
| Reachable | `GET /api/ecosystem/v1/health` with the key | 200 with `contract: "ecosystem-bridge/1"` (a 404 is a warning) |
| Refuses a wrong key | `GET …/capabilities` with a made-up key | 401 or 403 |
| Accepts the key | `GET …/capabilities` with your key | 200 JSON |
| App id | reads `app` | equals the app the owner connected |
| Contract, versions | reads `contract`, `versions` | this contract; a shared version |
| Categories | reads `offers` | every offered category may be sent by you (unknown ones are a warning) |
| Envelope | `GET …/changes?since=0&limit=2` | every event passes the envelope and its payload schema |
| Schema version | reads the page's `schemaVersion` | `1` (missing is a warning) |
| Cursor | follows `next` | 200, and no event repeats |
| Paging | when `more` is true, the next page | it arrives and isn't empty (not tested if everything fits on one page) |
| Deletions | deletes in the first page | `payload: null` (not tested if none are seen) |
| Errors | `GET …/not-a-route` | 404 with a JSON `error` |
| Retry | any 429 seen (now or in the last sync) | it sends `Retry-After` (not tested if never seen) |

The result is kept until the address changes or the app is disconnected.

## Owner configuration (what the owner will do, once each)

1. In **your app**: create a key for Ash HQ (Ecosystem/Integrations settings), choose which categories Ash HQ may read, and note your app's https address.
2. In **Ash HQ** → Ecosystem → your app: enter the address, paste the key, **Check** (confirms the contract version), choose what Ash HQ receives, and run the **Contract check**.
3. Optional: in Ash HQ, **Issue a key** for your app and choose what Ash HQ shares back. Paste that key into your app's settings together with Ash HQ's address.
4. Done. Ash HQ syncs every 15 minutes. Either side can pause, rotate keys, revoke, or disconnect (keeping or deleting what it received).

## Reference: what Ash HQ does today

- Ash HQ serves the three endpoints as a source and pulls yours every 15 minutes, with retries and backoff.
- Received records are kept as read-only copies and appear on Ash HQ's calendar ("Other apps" layer), in its morning briefing and on its Overview, labelled with your app's name. Revenue and income records are treated as private finance data.
- Sprint 11: received copies are searchable in Ash HQ's Search ("From your other apps"). Search covers only categories the owner still receives, and money categories only when private items are allowed in search. Each result shows your app's name, when the copy was last synced, whether your app is reachable, and your `url` deep link (https only). Ash HQ's coordinator also flags a business week more than 10% over the capacity you state (from `workload` or `forecast`), labelled as an estimate.
- Tested against mocks of your apps: duplicates, stale and out-of-order revisions, deletions, partial failures with atomic cursors, outages, refused keys, version mismatches, junk responses, resync after compaction, rewinding for newly chosen categories, retention and disconnect. **No live connection has been tested**, because neither app implements the contract yet.
