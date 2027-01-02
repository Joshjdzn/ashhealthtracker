# Ecosystem Bridge: security

This covers Ash HQ's side of `ecosystem-bridge/1`. It is a self-review with tests, not an independent audit.

## What could go wrong, and what stops it

| Risk | Control | Evidence |
|---|---|---|
| Another app reads personal data it shouldn't | Sharing starts off for every category. The **source** (Ash HQ) decides at request time, from the owner's current choices, what each calling app may read. A caller can't ask for more. Categories are per direction and per app: Entertainment OS can't read Specular HQ's categories. | `source: keys, source-side permissions…` test |
| Private details leak inside allowed data | Outbound payloads are built from allow-lists of fields (`outboundItems`), never by filtering a record. Busy blocks carry start, end and all-day only; travel carries dates and "none/limited", never where. Bridged records (received from another app) are never sent out. | `contract: what Ash HQ would share is availability only` test (titles, places, notes, names and reasons checked absent); the owner's **Preview** shows exactly what would leave |
| Health, journals, people, money, documents, communications | None of these is an outbound category; `NEVER_SHARED` lists them; a test checks no outbound category names them. | contract test |
| Stolen or guessed keys | Keys are 24 random bytes (`ebk1_<id>_<secret>`); only an HMAC fingerprint (`vault.domain("ecosystem").mac`) is stored; comparison is constant-time. Keys expire (180 days), can be rotated with a 7-day overlap, and revoked at once. Per-key rate limit (120 requests a minute, then 429). Refusals are logged in the security log without the key. | `source: revocation, rotation…` test |
| Keys exposed through URLs, logs, pages or exports | Keys travel only in the `Authorization` header. The page never receives a key or a fingerprint after issue (shown once, `cache-control: no-store`). Keys pasted from other apps are sealed (AES-256-GCM, bound to the peer by associated data) and never returned. The overview test checks neither appears. | same test; `GET /api/ecosystem` shape |
| Reaching internal addresses (SSRF) | Peer addresses must be https on port 443 with a public name (`checkPublicUrl`); every outbound request goes through `netguard` (public addresses only, checked on the connection, no redirects). | `disconnect…` test refuses `http://10.0.0.5` and `https://localhost` |
| A malicious or broken peer | Every received envelope is validated against the contract (field allow-list, category direction, `source` must be the app pulled from, payload schema with lengths and formats). Invalid ones are counted and dropped, never stored. Pages are size-limited (4 MB, 200 events). Received text is shown escaped. Links must be `https://`. | `receiver: import once…` test (wrong-direction and echoed events refused) |
| Replays, duplicates, reordering | `eventId` dedupe (bounded set per peer); revisions must increase; tombstones keep their revision. | `contract: idempotent import plan` test |
| Loops between apps | Ash HQ never republishes received records; events claiming `source: "ash-hq"` are ignored on receipt. | receiver test |
| Half-written syncs | Each page's records and the advanced cursor are one transaction; a failed write leaves both unchanged. Writes carry the job's lease fence. | `receiver: the import and the cursor are one write` and `a failure mid-sync…` tests |
| Sensitive changes made by someone at an unlocked device | Sharing more, pointing a peer at a new address, saving a peer's key, issuing or rotating keys and disconnecting all require a recent sign-in (`recent()`), and are logged (`ecosystem.*` security events). Revoking doesn't (it only narrows). | route code in `server/app.mjs` |
| Cross-site requests | Peer routes use no cookies (bearer only) and are GET-only; owner routes are behind the session and the existing cross-site write check. | `s6content` route sweep (every `/api/ecosystem/*` route refuses without a session or key) |
| Data at rest | Outbound events and published state are sealed ext collections (`ecoevt`, `ecopub` in `SEALED_COLLS`). Received records are ordinary records: encrypted when record encryption is on; money categories are marked private, so the off-site copy leaves them out unless allowed. | `source` test checks the ext file doesn't contain payload text |

## What is not covered

- No live peer exists, so nothing here proves interoperability with Specular HQ or Entertainment OS: only with the contract fixtures and the mock peers.
- Keys are bearer tokens. Anyone holding a valid key can read what's shared with that app until it's revoked or expires. There is no mutual TLS or request signing in v1.
- The rate limit is per process, in memory. It resets when the server restarts.
- Once another app has received something, Ash HQ can't recall it. Revoking stops further reads, and unsharing sends tombstones that a well-behaved peer applies.
