# Ecosystem compatibility report (Sprint 12)

Sprint 11 reported both peers as unavailable. In Sprint 12 I looked for their latest code in the repositories this account can reach, instead of assuming there was none. Each peer was compared field by field, and Ash HQ was adapted where needed, so neither app has to rewrite its bridge.

## What was found

| Peer | Where | What it implements | Result |
|---|---|---|---|
| **Specular** (the business platform, "Specular HQ" in the bridge) | `Joshjdzn/ashspecular`, branch `claude/sprint-02-review-1798855454`, commit `7f59551` (2 Jan 2027), `src/ecosystem/` | Its own **provisional** contract, `specular-bridge/provisional-1` (its comments say no common specification was available to it) | **Works with Ash HQ through an adapter.** Tested against Specular's **real bridge code** running locally on a scratch database (below). Not yet tested between the two live deployments. |
| **Specular HQ** (forums and institutional memory) | `SpecularOfficial/specular-hq` (all branches) | No bridge code. Its spec mentions "the ecosystem" only as a shared stack | Not a bridge peer today |
| **Entertainment OS** | No repository with a bridge was found. `joshjrath/newimdb` ("Watch Journal": movies, TV, anime) has no bridge code on either branch | None found | **Waiting for its contract.** Ash HQ's side is ready (`ecosystem-bridge/1`). If Entertainment OS is built elsewhere, a sanitized contract file is all that's needed to compare. |

## Specular: field-by-field comparison

| Dimension | Ash HQ (`ecosystem-bridge/1`) | Specular (`specular-bridge/provisional-1`) | How it's bridged |
|---|---|---|---|
| App ids | `ash-hq`, `specular-hq`, `entertainment-os` | `ash-hq`, `entertainment-os`; itself as the receiver | Same ids. Nothing to map |
| Transport | pull: the reader calls `GET /api/ecosystem/v1/changes` | **push**: the sender POSTs one message to `/bridge/v1/<sender>/inbound` | Ash HQ pushes to Specular (`server/ecoadapt.mjs`) |
| Authentication | bearer key issued by the source (`ebk1_…`, fingerprint stored) | **HMAC-SHA256** over `METHOD\nPATH\nTS\nNONCE\nsha256(body)`, `X-Bridge-Key/Timestamp/Nonce/Signature`, ±300 s, single-use nonce | Ash HQ signs exactly as Specular verifies. Specular's credential (`keyId:secret`) is sealed and bound to Specular's origin |
| Versions | `contract` + `versions` negotiation | `protocol` literal, one accepted value | Ash HQ stores which contract each app speaks (`protocol` per app) |
| Permission categories | `personal.vacation`, `personal.unavailable`, `personal.travel`, `personal.availability`, `personal.workprefs`, `personal.capacity` | scope `in:availability` → kind `availability.window` | vacation → `time_off`; unavailable, travel and busy → `unavailable` (travel with work → `tentative`). **Not sent:** working pattern and weekly capacity (Specular has no kind for them; the page says so) |
| Record schema | envelope `schema/source/eventId/recordId/type/category/rev/op/at/cursor/payload` | strict envelope `protocol/messageId/kind/occurredAt/sentAt/revision/payload`; payload `externalId, kind, startsOn, endsOn, startTime?, endTime?, confidence` | `js/hq/ecoadapt.js` builds exactly those fields (Specular refuses unknown fields) |
| Currency | integer minor units + ISO code | not defined yet (its `finance.summary` isn't produced) | Nothing sent. Recorded as open |
| Time zones | instants in UTC, civil dates | civil dates and `HH:MM`, in the organisation's zone (America/New_York) | busy blocks converted to New York local time, split per day over midnight; DST handled (tested on 14 Mar 2027) |
| Cursors, pagination, snapshots | opaque cursors, keyset-paged snapshots | none (push) | Not needed: Ash HQ tracks what Specular accepted, per record, with the revision (`eco.pushed.<app>`, tagged with the connection's epoch) |
| Revisions | `rev` grows per record | `revision` grows per `(kind, externalId)`; older or equal is stale | Ash HQ's record revision. A removal sends a tombstone with a higher revision |
| Tombstones | `op: "delete"`, payload `null` | payload `{ externalId, deleted: true }`; a tombstone stays dead | A window no longer shared, moved or cancelled gets a tombstone |
| Idempotency | `eventId` | `messageId` (an accepted repeat is a duplicate) | Message ids are deterministic (`<externalId>.r<revision>`), so a retry is never applied twice |
| Errors | JSON `{ error, code }` | JSON `{ ok: false, error }`; 401, 403, 409, 413, 422, 429, 503 | Each answer is mapped to what the owner sees and whether to retry (`readSpecularAnswer`) |
| Kill switch | pause per app | `ECOSYSTEM_BRIDGE_LIVE=on` plus an enabled connection | A 503 is reported as "switched off", and the message waits |
| Specular → Ash HQ | — | built (`buildExport`) but **not sent yet** ("awaiting the common specification") | Ash HQ can already receive it. `POST /bridge/v1/specular-hq/inbound` uses Specular's signing scheme with a secret Ash HQ issues. Its `owner.deadlines`, `alerts` and `vo.workload` shapes map to commitments, alerts and metrics. **Ready, not proven:** Specular has no sender yet |

## What was tested, and how

| Test | What it is | Result |
|---|---|---|
| **Specular's real code** | Specular's unmodified `src/ecosystem/bridge.ts` (`handleInbound`, migrations 001–084) on a local Postgres scratch database, behind a thin HTTP wrapper doing what its Fastify route does. Ash HQ runs locally with sample trips, days off and events, and pushes to it | **17/17 checks passed:**<ul><li>the contract check (reachable, wrong signature refused);</li><li>7 windows stored with the right kinds, dates and New York times, and no titles or places;</li><li>a second sync sends nothing;</li><li>a moved vacation updates;</li><li>a cancelled event leaves a tombstone;</li><li>a resend is recognised as a repeat;</li><li>a 503 from its kill switch is reported and delivered once switched back on;</li><li>a wrong credential is refused and reported.</li></ul>Log: review archive `evidence/interop-specular-real-code.log` |
| Regression tests (`test/s12adapt.test.js`, 9) | In-process double of Specular's inbound checks as its source states them, plus the pure mapping, signature, DST, push plan, refusals, a disconnect mid-run, the probe, and receiving signed messages (replay, bad signature, stale timestamp, unchosen and unknown kinds, after disconnect) | pass |
| A bug this found in Ash HQ | Vacation sharing read a trip field that doesn't exist (`kind`), so **vacations were never shared** with any app. Travel read a non-existent `workWhileAway` | Fixed: trips' `purpose` decides (see `VACATION_PURPOSES`) |

**Not tested:** the two live deployments talking to each other. That needs the owner's credentials and addresses (checklist below). Entertainment OS: no contract to test against.

## Owner checklist: Specular (about five minutes, once both are deployed)

1. **In Specular:** Settings → Ecosystem Bridge → Ash HQ:
   - tick **"Approved availability windows"** (`in:availability`);
   - press **Issue credential** and copy the `spec_ashhq_…:…` value (shown once);
   - press **Enable**.
2. **In Specular's Railway service:** set `ECOSYSTEM_BRIDGE_LIVE=on` (its kill switch; off means nothing is accepted).
3. **In Ash HQ:** Ecosystem → Specular HQ:
   - step 1: **Specular's current contract (provisional-1)**;
   - step 2: Specular's https address;
   - step 3: paste the credential;
   - step 4: switch on what to share (vacation, days off, travel, busy times) and press **Preview** to see the exact windows;
   - step 5: **Run the check**;
   - step 6: **Sync now**.
4. Check Specular's Ecosystem page: the sync history should show "accepted".

Both apps' own encryption and sign-in stay separate; neither reads the other's database. To stop: in Ash HQ use **Pause** or **Disconnect**, and in Specular use **Disconnect**. Specular keeps what it received until you remove it there (its disconnect offers keep, archive or remove).

## Open items for the common contract

These are choices for the owner or the Specular project, not defects:
- One transport for all three apps. Ash HQ speaks both, so either works.
- Specular's outbound sender, and a `revision` on its outbound envelopes (its exports don't carry one yet; Ash HQ orders them by time until they do).
- Kinds for a weekly working pattern and weekly capacity, if Specular wants them.
- Currency representation for `finance.summary`. Ash HQ proposes integer minor units plus an ISO code.
