# Ecosystem Bridge v1: specification

**Contract:** `ecosystem-bridge/1` · **Apps:** `ash-hq`, `specular-hq`, `entertainment-os` · **Status in Ash HQ:** implemented and tested against mock peers; no live connection exists yet (neither peer app has implemented the contract as of this sprint).

Machine-readable copies, generated from `js/hq/ecosystem.js` by `node scripts/ecosystem-spec.mjs` (a test fails if they drift):

| File | What it is |
|---|---|
| `docs/ecosystem/openapi.json` | OpenAPI 3.1 for the three peer endpoints, with every schema and the category table (`x-categories`) |
| `docs/ecosystem/schemas/envelope.schema.json` | JSON Schema 2020-12 for one change envelope |
| `docs/ecosystem/schemas/changes-page.schema.json`, `capabilities.schema.json` | the two response bodies |
| `docs/ecosystem/schemas/payloads/<type>.schema.json` | one payload schema per record type (31) |
| `docs/ecosystem/categories.json` | every category: from, to, payload type, label, what the receiver does with it |
| `docs/ecosystem/fixtures/*.json` | valid pages for each app, a tombstone, a resync page, and invalid events with the reason each must be refused |

## 1. Principles

1. **Three independent apps.** Each keeps its own database, authoritative records, sign-in, encryption and backups, and keeps working when the others are down. There is no central service and no shared database. No app ever sees another's login password or session cookie.
2. **The source decides.** What an app may read is decided, at request time, by the app the data comes from, using its own owner's choices. A reader can't widen that by asking for more.
3. **Off by default.** Every category in both directions starts off. The owner switches categories on in the app they come from (sharing) and in the app they go to (receiving).
4. **Pull, with per-direction keys.** Each app exposes the same three endpoints as a source. A reader pulls with a bearer key that the source issued to it. Ash HQ → Specular HQ and Specular HQ → Ash HQ use different keys.
5. **Copies stay copies.** Received records are kept apart from the receiver's own records, labelled with their source, and read-only. The source stays authoritative: Specular HQ for business tasks, Entertainment OS for detailed media tracking and ratings.
6. **No loops.** An app never republishes what it received from another app.

## 2. Endpoints (every app, as a source)

All are `GET`, HTTPS only, with `Authorization: Bearer <key the source issued to you>`. A missing, unknown, revoked or expired key gets `401`. Too many requests gets `429` with `Retry-After`.

| Endpoint | Returns |
|---|---|
| `/api/ecosystem/v1/capabilities` | `{ contract, app, name, versions: [1], schemaVersion, offers: [categories YOU may read now], accepts: [categories this app's owner chose to receive from you], endpoints, limits: { maxPage, ratePerMinute, retainDays }, serverTime }` |
| `/api/ecosystem/v1/changes?since=<cursor>&limit=<n>` | a page: `{ contract, app, schemaVersion, events: [envelope…], next, more, resync?, snapshot?, serverTime }` |
| `/api/ecosystem/v1/health` | `{ contract, app, ok: true, serverTime }` (reachability and key check) |

### Paging, cursors, snapshots

- `since` is an opaque cursor the source gave you (`next` from the previous page). Start with `since=0`, which returns a **snapshot** of everything you may read now (paged; `snapshot: true`), ending with a `next` that continues incrementally.
- `limit` is 1–200 (default 200). `more: true` means another page is ready now.
- A cursor older than what the source retains gets `{ events: [], resync: true }`: start again with `since=0`. After a complete snapshot, a reader removes any copy it holds that the snapshot didn't include (that record was deleted while the reader was away).
- The cursor advances past events you aren't allowed to see. You never learn they existed.
- **Snapshots (clarified in Sprint 12).** Every page of a snapshot carries `snapshot: true`. A snapshot holds the *current* state of each record you may read, never deletions. It is ordered by a key that is fixed when the record first appears (Ash HQ: a per-record order number; cursor `snap.<upto>.o<n>`), **not by offset**, so a record changed, added or deleted while you page can't shift the pages and make you skip another. The last snapshot page has `more: false` and a `next` that continues incrementally from where the source was when the snapshot began: read at least one more page from it, because changes made while you paged arrive there. A record changed mid-snapshot may therefore reach you twice (same or newer `rev`); drop the repeat by `eventId`/`rev`.
- A source must not answer `more: true` with a cursor that doesn't move. Readers refuse such a page (Ash HQ stops the run and keeps its cursor).

### Versioning

`versions` in capabilities lists the contract versions the app speaks. Readers use the highest version both sides speak, and refuse to sync (reporting "incompatible") when there is none. Unknown categories in `offers` or `accepts` are ignored and reported. A breaking change is a new version (`ecosystem-bridge/2`) served alongside v1 until every peer has moved.

## 3. The envelope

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
  "payload": { "title": "Campaign cut due", "due": "2027-01-14", "dueTime": "17:00", "tz": "America/New_York", "status": "open" }
}
```

| Field | Rule |
|---|---|
| `schema` | exactly `ecosystem-bridge/1` |
| `source` | the app the record belongs to; must be the app you pulled from, and must be the `from` of the category |
| `eventId` | unique per change (6–120 chars `[A-Za-z0-9_.:-]`). The same `eventId` twice must have no effect. |
| `recordId` | the source's stable id for the record (never reused for another record) |
| `type` | the payload type; must match the category's type |
| `category` | one of the categories in §5 |
| `rev` | integer ≥ 1, strictly increasing per record. A receiver ignores any event whose `rev` isn't newer than what it holds (out-of-order and stale deliveries are harmless). |
| `op` | `create`, `update` or `delete`. A delete is a **tombstone**: `payload: null`, and its `rev` still counts (an older update can't bring the record back). |
| `at` | when the change happened, ISO 8601 with `Z` or an offset |
| `cursor` | the position of this event in the source's feed |
| `payload` | the permission-filtered fields for `type` (§4); no other fields allowed |

## 4. Units and representations

- **Instants:** ISO 8601 with a zone (`2027-01-06T16:00:00Z`). **Dates:** `YYYY-MM-DD`, real calendar dates, no zone (a calendar day). **Times of day:** `HH:MM` 24-hour, with a `tz` (IANA) when it matters. **Months:** `YYYY-MM`.
- **Money:** `amountMinor` as a whole number of minor units (cents) plus a `currency` (ISO 4217, three capitals). Never floats. Revenue and income are reported figures, not bank transactions: the receiver keeps them apart from its own money records and labels them as coming from the source.
- **Durations:** whole minutes.
- **Text:** plain text, length-limited per schema. Deep links (`url`) must be `https://` and point back into the source app.

## 5. Categories

Every category has exactly one direction. The full table with payload schemas is `docs/ecosystem/categories.json`.

**Specular HQ → Ash HQ:** `business.deadlines` (deadline), `business.meetings` (meeting), `business.workload` (workload), `business.tasks` (task, owner-assigned only), `business.production` (production), `business.forecast` (forecast), `business.metrics` (metric, only those the owner picks in Specular HQ), `business.revenue` (revenue), `business.income` (income: approved distributions and pay), `business.alerts` (alert), `business.commitments` (commitment), `business.availability` (availreq).

**Entertainment OS → Ash HQ:** `entertainment.activity`, `entertainment.time`, `entertainment.releases`, `entertainment.active`, `entertainment.planned`, `entertainment.genres`, `entertainment.watchlists`, `entertainment.completed`, `entertainment.interests`, `entertainment.goals`.

**Ash HQ → Specular HQ (availability only):** `personal.availability` (busy blocks: start, end, all-day; nothing else), `personal.unavailable` (dates, no reason), `personal.travel` (dates and "none"/"limited", never where), `personal.vacation`, `personal.workprefs` (working days and hours), `personal.capacity` (weekly minutes).

**Ash HQ → Entertainment OS:** `personal.leisure` (free windows), `personal.entwindows` (preferred weekly windows), `personal.interests` (ones the owner lists for sharing), `personal.entgoals` (goals the owner marks as shareable), `personal.socialplans` (owner-approved plans with a generic title and no names), `personal.entprefs`.

**Specular HQ ↔ Entertainment OS** (implemented in those apps; names reserved here): `media.franchise`, `media.trends`, `media.releases`, `media.priorities`, `media.metadata`. Only public franchise and media information. The owner's private viewing history must never flow from Entertainment OS to Specular HQ as business intelligence.

**Never shared by Ash HQ, in any category:** health, people and relationships, locations, journals, finances, documents, communications, calendar titles and notes, and anything marked private.

## 6. Sync behaviour (what a receiver must do)

1. `GET capabilities`: check the contract version and that `app` is who you expect.
2. Request only categories that are in `offers` **and** that your own owner chose to receive.
3. Page through `changes` from your stored cursor. Validate every envelope (schema, category direction, payload schema). Refuse invalid ones and count them; never store them.
4. Drop events whose `eventId` you've seen (keep a bounded set), and events whose `rev` isn't newer than what you hold.
5. Write each page's records **and the new cursor in one transaction**. A crash must never leave the cursor ahead of the data.
6. On `resync`, restart from `since=0` and, after the snapshot, remove copies the snapshot didn't include. **Only after a complete, valid snapshot** (Sprint 12): keep the snapshot's membership durably, page by page, in the same transaction as each page and cursor, so a snapshot that stops at a page limit, fails, or spans a restart still knows its earlier pages; if any snapshot page held an event you couldn't read, don't remove anything (absence is unproven); write the removals, the cleared snapshot state and the final cursor in one transaction.
6a. Fence a sync on your own settings (Sprint 12): if the owner disconnects the app, revokes a received category, changes its address or key, pauses or resets while a sync is part-way, the sync must write nothing more. Ash HQ keeps a revision per app and every page write is refused unless it is unchanged.
6b. Bind the key a source gave you to the address it was given for: never send it to another origin (Ash HQ forgets the key when the address changes).
7. Back off on errors (Ash HQ: 1, 2, 4 … 60 minutes), honour `Retry-After`, and keep what you already received when the source is unavailable (shown as last known).
8. When the owner newly chooses a category to receive, rewind to a snapshot (events for it were skipped before).
9. Never republish received records.
10. Retention: keep received history only as long as the owner chose (Ash HQ default: 365 days; future-dated items such as deadlines are kept until they pass).

## 7. What a source must do

- Issue a separate key per reading app. Store only a keyed fingerprint. Let the owner see, rotate (with an overlap) and revoke keys, and expire them (Ash HQ: 180 days, 7-day rotation overlap).
- Decide what each caller may read from the owner's current choices at request time, not from the key's creation time.
- When the owner newly shares a category, publish its current items as new events (with new cursors), so readers get them incrementally. When a category is unshared, publish tombstones for what the reader holds; tombstones are delivered even though the category is no longer shared.
- Produce payloads from allow-lists of fields, never by filtering a full record.
- Rate-limit per key. Never put keys in URLs. Log refusals, not keys.

## 8. How Ash HQ implements it

| Part | Where |
|---|---|
| Contract, categories, schemas, validation, negotiation, outbound builders, import plan | `js/hq/ecosystem.js` (pure, shared by server and page) |
| Peer routes, keys, rate limits, publishing, compaction, pulling, sync job, settings | `server/ecosystem.mjs` |
| Mock peers (tests and fixtures only) | `server/ecomock.mjs` |
| Received records | record kind `bridged` (in backups and restore; money categories marked private, so they're kept off-site like finance) |
| Outbound feed | sealed ext collections `ecoevt` (events, cursor = sequence) and `ecopub` (what's currently published) |
| Settings and state | meta `eco.peers` (inbound keys sealed with `vault.domain("ecosystem")`, bound to the peer and its origin; per-app `rev` and `epoch`), `eco.keys` (fingerprints; changed only through atomic updates, `server/credstore.mjs`), `eco.seq`, `eco.floor`, `eco.cursor.<app>`, `eco.seen.<app>`, `eco.sync.<app>` (epoch, snapshot in progress, last snapshot), `eco.snapm.<app>.<n>` (a snapshot page's membership), `eco.status.<app>` |
| Owner routes | `GET /api/ecosystem`, `PUT/DELETE /api/ecosystem/peers/:app`, `POST …/key`, `POST …/check`, `GET …/preview`, `POST /api/ecosystem/keys`, `DELETE /api/ecosystem/keys/:id`, `POST /api/ecosystem/sync` |
| Page | `#/ecosystem` (`js/hq/ecosystemview.js`), linked from the Connections Centre |
| Where received data is used | the calendar's **Other apps** layer (`bridgedCalItem`), the morning briefing (`linkedSection`), an Overview card (next few days and workload) |
| Tests | `test/s10ecosystem.test.js` (13): the contract, Ash HQ as a source over HTTP, Ash HQ as a receiver against mock peers, the generated spec |

The sync runs as the `ecosystem` job in the Sprint 09 engine: every 15 minutes, fenced by its lease, with its own history. Dry runs contact no other app.
