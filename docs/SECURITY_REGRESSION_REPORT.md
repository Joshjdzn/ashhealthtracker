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
