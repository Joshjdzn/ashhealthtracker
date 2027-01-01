# Security and privacy regression: Sprint 09

Sprint 09's server-side automation, Connections Centre, notifications, Ask Ash tools, trip readiness, offline itinerary, Overview, session-safe saves, compression and the Apple additions, checked against the Sprint 06 architecture (`SECURITY_AUDIT.md`, `THREAT_MODEL.md`). This is a self-review with automated tests. It is **not** an independent professional audit. Nothing was tested against production data, and no real account was connected.

## What was checked, and how

| Area | Result | Evidence |
|---|---|---|
| Automation acts only inside Ash HQ | The server engine applies only `SAFE_FIELDS` on transactions (now also `kind` = transfer or payment and `toAccountId`; nothing else widened), never amounts, dates or text, and never creates, deletes, sends, pays, books, cancels, trades or invites. | `s9jobs`, `s8security` (updated, with value limits), `s9autopilot` |
| New autonomous actions need the owner | Only `categorize`, `subcharge` and `tripexp` can be set to Auto (`cleanHQ` drops Auto for anything else). Turning one to Auto is treated like widening what leaves the server: it needs a recent sign-in (403 `reauth` otherwise) and a confirmation in the page; turning it off never asks. No detector was set to Auto on anyone's behalf. | `s9security`, `s9migration` |
| Approvals can't be forged | Applying a suggestion uses the server's own proposal (the client only picks indices). A duplicate pair must be one the suggestion lists and may set only `dupOf`. Forged pairs and extra fields are refused with nothing changed. | `s9security`, `s9jobs` |
| Atomic and reversible | Records and their history entries are written in one transaction (Postgres) or one write with rollback (file). Big batches are split into history entries that fit, in the same write. (Before this sprint's audit a big run lost part of its history; now fixed.) Undo is atomic and leaves anything you changed since. | `s9jobs`, `s9migration` |
| One run at a time | Leases (one SQL statement on Postgres) give one scheduler and one run per job across workers, tabs and devices. | `s9jobs` (10 concurrent attempts, 1 winner; two engines, 1 run) |
| Routes need a session and refuse other sites | New routes: `/api/automation*`, `/api/notifications/snooze`, `/api/notifications/history`. The `s6content` sweep covers every `/api` route; `s9security` checks these explicitly, including a cross-site write refused before anything runs. | `s6content`, `s9security` |
| Encryption at rest | The engine's run history (`jobrun`) is a sealed ext collection: only the id, time and tags stay readable. Job state holds no record contents. | `s9security`, headless evidence |
| Ask Ash | New tools (`attention`, `spending_change`, `travel_conflicts`, `week_ahead`) sit behind the existing categories. Autopilot reads only allowed kinds for Ask Ash, never private records, and never health. (A test caught a travel finding naming a bill while money was off; inputs are now filtered by category.) Links returned are internal `#/` addresses only, de-duplicated, at most 8. | `s9ask` |
| Notifications | New categories inherit the Ash HQ setting. Discreet titles stay on by default (lock screens). Snooze is limited to 14 days. Failure alerts name the job, never record contents. | `s9notify` |
| Offline copy | Only on request, per device, one trip: times, titles and places (and addresses and phones if chosen). Never confirmation codes, costs, documents, people or notes. Removed two days after the trip, on sign-out, or when the trip is deleted, cancelled or made private. Sample trips and private trips can't be kept. | `s9travel`, browser check |
| Service worker | Caches no data: only the offline page's own script. Pages always come from the network; the offline page is used only when the network fails. It never handles `/api/`. The offline page has its own content policy and makes no requests. `js/offline.js` is the only new file served without a session, and it holds no data. | `s9travel`, `s9security` |
| Session expiry | A save refused with 401 keeps the change in the page (like offline) and offers "Sign in again" in a new tab. Reads with nothing unsaved still go to sign-in. Nothing is stored outside the page's memory. | `s9pwa`, browser check |
| Compression | Only the state read (no credentials, no request input) and the page's own files are compressed; answers that include request text (search) aren't, to avoid BREACH-style leaks. | `s9perf` |
| Shortcuts and Siri actions | `#/do?a=…` only plans a change that one tap confirms; weight and expense open the editor. There's nothing destructive in the list, unknown actions are refused, and input is bounded. A malicious link can at most show a confirm screen. | `s9ios` |
| Share Target | Shared text becomes a capture to confirm, never a saved record on arrival. | `s9ios` |
| Migrations and restore | Sprint 08 settings load with defaults and keep every choice (trusted reads as Auto). Backups and restores carry levels, engine settings and split history, and restored entries still undo. Engine run state isn't backed up (it's rebuilt), so a restore never replays anything. | `s9migration` |
| Content policy | No inline handlers; no new outside hosts, scripts or images. The offline page is served by the service worker with its own strict policy. | browser console checks (no errors on any checked page) |

## Changes made during the review
- `applyOps` splits big batches into complete history entries (the bug above).
- Ask Ash: Autopilot's inputs are filtered by allowed category, not only its outputs.
- The achievement toast was 120 px tall and its buttons couldn't be tapped on phones: a motion effect shared its class name. Renamed.
- The Export list's Travel choice had no label.

## Open items (honest)
- Setting a check to Auto lets it change categories and links by itself. Each change is logged and undoable, and the Autopilot page and notifications show them, but a wrong category could sit unnoticed until you look.
- The offline copy and unsent changes live in the browser. "Sign out and clear this browser" and a remote wipe clear them; a plain sign-out clears the offline copy. Anyone with the unlocked device can read the offline itinerary (which is why it's opt-in and leaves out sensitive fields).
- Shortcuts actions rely on the signed-in browser session; there's no token-based (hands-free) API yet. That would be a new external permission for the owner to decide on (see `APPLE_INTEGRATION_ROADMAP.md`).
- No independent penetration test has been done.

---

# Security and privacy regression: Sprint 08

Sprint 08's automation engine, command centre, calendar additions and editors, checked against the Sprint 06 security architecture (`SECURITY_AUDIT.md`, `THREAT_MODEL.md`) and the Sprint 07 review below. This is a self-review with automated tests. It is **not** an independent professional audit.

## What was checked, and how

| Area | Result | Evidence |
|---|---|---|
| Automation cannot act outside Ash HQ | Autopilot proposes; its only changes are to a transaction's `category`, `catBy`, `billId`, `tripId` and `dupOf`. Any other kind or field refuses the op. No op changes an amount or a date, creates or deletes a record, sends, invites, pays, buys, cancels or books. The new modules make no network requests. | `s8security` (field limits, no acts that send or pay, source scan for requests), `s8autopilot` |
| Automatic changes need your permission | Only three organising detectors can be trusted; `cleanHQ` drops trust for anything else, and `planRun` ignores untrusted or untrustable detectors even if a setting says otherwise. The trusted runner never runs on sample or explore data. | `s8security`, `s8autopilot` |
| Reversible and auditable | Every applied change is an `autolog` record with previous and new values. Undo restores only fields still holding Autopilot's value. An op is applied at most once ever, so an undone change isn't re-applied. | `s8autopilot` |
| Input validation | Autopilot op ids must be well formed (an id like `../x` was accepted before this review; now refused). New settings (`autopilot.trust`, `overview.command`, `calendar.auto/templates/specular`) keep only known keys, cap lengths and counts (30 templates, 20 words), and clamp durations. | `s8security` |
| Privacy groups and backups | `autolog` is in `DATA_ITEMS` (backed up, exported, restored) and in the finance group (left out of the off-site link and the Google Sheet unless finance is allowed). It's a record kind, so record encryption covers it when switched on. | `s8security`, `s8migration`, sealed-suite run |
| Outside calendars | Google's event colours are read for display only and never written back (`toGoogle` has no colour). Specular marks are local: nothing is copied to or from Specular HQ. Sync, repeats and guest confirmation paths are unchanged. | `s8security`, `s8calendar` |
| No guessed figures | Editors never pre-fill an amount from last time: layouts can't ask for it, and `forms.js` refuses it (`NEVER_REMEMBER`). Merchant autofill copies category and account from your own records, never the amount. Savings pace ignores future contributions; an unknown balance is never treated as zero. | `s8security`, `s8wealth` |
| Content policy | A new inline event handler (Planning what-if) was blocked by `script-src 'self'`; replaced by a registered form. No new outside hosts, images or scripts. | browser console check |
| Authentication on routes | No new server routes in Sprint 08. The route sweep (`s6content`) still covers every `/api` route. | `s6content` |
| Migrations | Sprint 07 settings load with defaults and keep every choice; a pre-Sprint 08 backup restores and the Sprint 08 one restores forward; export/import carries automation history. | `s8migration` |

## Changes made during the review
- `safeOps` now requires well-formed record ids.
- `forms.js` refuses to remember any amount-like field, whatever a layout asks (`NEVER_REMEMBER`), so a future layout can't introduce a silent guess.
- The what-if's inline `onsubmit` was removed (it was blocked by the content policy anyway).

## Open items (honest)
- Trusting a detector lets it change categories and links on its own. Each change is logged and undoable, but a wrong category could sit unnoticed until you look at the history.
- Remembered choices live in the browser's local storage (`ash-last:*`). They are ids and category names, not amounts, but anyone with access to the unlocked browser can read them.
- No independent penetration test has been done.

---

# Earlier: Sprint 07

Sprint 07's Travel and Wealth work, checked against the Sprint 06 security architecture (`SECURITY_AUDIT.md`, `THREAT_MODEL.md`). This is a self-review with automated tests. It is **not** an independent professional audit.

## What was checked, and how

| Area (brief M34) | Result | Evidence |
|---|---|---|
| Authentication on new routes | Every `/api` route, including the new `/api/bin`, `/api/bin/restore` and `/api/shares`, refuses without a session and with a half-finished sign-in. The sweep reads the routes from source, so a new route can't be missed. | `s6content` "every API route refuses without a session" |
| MFA enforcement and sessions | Unchanged; new routes sit after the sign-in check, so two-step sign-in and session limits apply to them. | `s6auth`, `s6content` |
| Sensitive actions | Creating a share link needs a recent sign-in (`recent()`) and an explicit `confirm: true`; revoking is logged. | `s7share` |
| Safe sharing | A share is a frozen copy of the ticked parts, checked again on the server (`cleanShare`). Confirmation codes, private notes, other trips and other people's packing stay out by default. The public page has `default-src 'none'`, no scripts, `noindex` and `no-referrer`; unknown tokens answer 404 and expired ones 410; tokens are stored as keyed fingerprints; copies are sealed and bound to their id. Links aren't in backups, so a restore can't revive a revoked link. | `s7share`, `s7security` |
| Encryption at rest | Recently deleted (`bin`) is a sealed ext collection, searched by keyed tokens, and moved by `rekey` when the key changes. Records (including the new kinds) follow the owner's record-encryption switch. | `s7security` (a deleted loan's text isn't readable in the store file), `s7links`, `ASH_TEST_SEAL_RECORDS=1` run |
| Privacy groups and off-site copies | Every new kind (`reservation`, `place`, `travelkit`, `expense`, `peer`, `loan`, `loyalty`) is in `DATA_ITEMS` and in the travel or finance group, so it's left out of the off-site link and the Google Sheet unless allowed. Money settings (including expected income) are left out with finance. Packing templates were added to the travel group during this review. | `s7security`, `s7links` |
| Financial safety | No route or Ask Ash tool can pay, transfer, withdraw, trade, order, book or cancel. The bank connector stays read-only. Reconcile never links on its own; a link needs a click and can be undone. | `s7security`, `s6content` (tool names), `s7ask` |
| Ask Ash boundaries | Travel and finance tools exist only when those categories are allowed. Trips send booking names, times and statuses only: never confirmation codes, seats, notes, travel documents or passport checks. Money tools send summaries, never account numbers or connection details. Limits and the sealed record of what was sent are unchanged. | `s7ask`, `hqprivacy` |
| API input validation | New record kinds and HQ settings are cleaned by schema (`cleanRecord`, `cleanHQ`): unknown keys dropped, lengths and counts capped, dates and amounts checked (an absurd expected-income amount or a bad date is refused). The server writes change history; a client can't forge it. | `s7links`, `s7security` |
| Unsafe files and external links | No new upload path. URL fields accept http(s) only. Maps and cancellation links open the outside service in a new tab (`noopener noreferrer`); no coordinates or outside requests are made for them. Outside images are never loaded (`img-src 'self' data: blob:`). | code review, `records.js` url type |
| Venmo CSV import | Parsed in the browser, previewed, duplicates skipped, saved as ordinary records with an import batch; nothing is sent elsewhere. | code review |
| Sensitive log filtering | New security events (`share.created`, `share.revoked`) log ids and counts, never tokens or content. | code review |
| Privacy-preserving search | New kinds are covered by the existing search rules for sensitive groups. | existing `hqprivacy` tests |
| Backups | New kinds are backed up, exported and restored; share links and Recently deleted aren't. | `s7security`, `s7links` |

## Changes made during the review
- `travelkit` (packing and preparation templates) joined the travel privacy group: templates can name personal items such as medication.
- Ask Ash's `trips` tool was rewritten to read reservation records (it still read the pre-Sprint 07 list) and to leave out confirmation codes, seats, notes and passport checks.
- A test found that passport checks could still have been sent, because preparation items carry the check's result rather than its rule. They're now filtered by position.
- Trip cover and subscription logo links were put into a CSS `url('…')` with HTML escaping only, so a crafted address could have closed the value (the page's policy already blocked any outside load). Now only images served by Ash HQ itself are used, percent-encoded for CSS; an outside link keeps the generated colours or initial, and the editors say why. URL fields already accept only http(s), so `javascript:` links were never possible.

## Open items (honest)
- The share page is a bearer link: anyone who has it can read the copy until it expires or is revoked. The owner is told this when creating one.
- Reservation confirmation codes are stored in the records like any other field (encrypted at rest only when the owner has switched record encryption on).
- Venmo and bank CSV content is trusted as data after the owner's preview; a maliciously crafted file could add misleading records, but not run code (all text is escaped when shown).
- No independent penetration test has been done.
