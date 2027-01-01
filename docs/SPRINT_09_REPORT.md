# Sprint 09 report: always-on intelligence, integrations and proactive assistance

## Summary

Ash HQ's automation now runs on the server, all the time, without a browser. It's safe to run on several workers, survives restarts and failures, and every change it makes can be undone. On top of that engine:
- Autopilot covers nine areas of life at four levels of autonomy.
- A Connections Centre tells the truth about every provider.
- Notifications are combined and snoozable.
- Ask Ash answers cross-department questions with links to the records.
- Trips say how ready they are and can be kept offline.
- The Overview is short.
- The app copes with lost connections and expired sessions without losing anything.

An Apple addendum added what an installed web app can do on iPhone and iPad, and a roadmap for what needs native code.

Everything was built in the existing architecture (Node, no framework, one Railway service, Postgres) with no new services, no paid services and no new external permissions. Nothing was tested against production data, and no real account was connected.

- **Tests:**
  - 726 pass (62 new);
  - 718 pass with every write encrypted (8 skipped);
  - the Postgres engine and backup tests pass;
  - smoke passes at every width and theme.
- **Reports:** `BACKGROUND_AUTOMATION.md`, `INTEGRATION_MATRIX.md`, `PERFORMANCE_REPORT.md`, `MIGRATION_RESTORE_REPORT.md`, `SECURITY_REGRESSION_REPORT.md` (Sprint 09 section), `TEST_REPORT.md`, `ARCHITECTURE.md`, `IOS_COMPATIBILITY_REPORT.md`, `APPLE_INTEGRATION_ROADMAP.md`, and `OWNER_SETUP.md` → Sprint 09.

## 1. The independent review's findings: fixed and demonstrated

| Finding | Fix | Shown by |
|---|---|---|
| Autopilot ran only in the browser tab | Server engine (`server/jobs.mjs`) and Autopilot job (`server/autopilotsvc.mjs`); the in-tab runner is removed | `s9jobs`, including a test that starts `node server.mjs` and watches it categorise with no browser; `evidence/HEADLESS_SCHEDULER_EVIDENCE.txt` |
| The bookings detector never received email bookings | `mailBookings` reads Travel-category threads (60 days) and passes them to the detector, as proposals that open the email | `s9jobs`, `s9autopilot` |
| Changes and their history were saved separately | `store.putItems` is all or nothing (a Postgres transaction, or one file write with rollback); `applyOps` and `undoLog` write records and history together | `s9jobs` under simulated write failures (`failWrite`) |
| ENOTEMPTY flakes in the share and notification tests | Root cause: the file store's delayed ext write recreated the folder during cleanup. `server.shutdown()` and `store.close()` flush and wait; the tests use them | `s9teardown` reproduces the old race and shows the fix |
| The Overview was long and repetitive | Department summaries, no duplicated sections, trip card only when relevant (§9) | 3,866 → 2,742 px desktop, 6,951 → 4,605 px phone |
| Dashboards and editors needed refinement | Checklist and Plan editors, "Add and start another", Settings groups, touch targets (§12) | browser checks, screenshots |

## 2. Always-on server automation

Schedules (every 30 minutes for Autopilot) and after-sync triggers (combined when several syncs finish together), with:
- **state:** last run, last success, next run, failures and last error in meta `job.<id>`;
- **run history:** sealed ext collection `jobrun`;
- **retries:** backoff from 1 minute to 60 minutes;
- **recovery:** of interrupted runs;
- **no duplicates:** leases prevent them across workers, tabs and devices;
- **controls:** pause all or one job, simulate, dry run and run now;
- **explanations** for every run;
- **atomic Undo.**

External actions remain the owner's own presses. Details and tests: `BACKGROUND_AUTOMATION.md`. Tested with two engines on one store, 10 concurrent lease attempts, interrupted runs, duplicate manual runs and simulated database write failures, on the file store and Postgres.

## 3. Autopilot 2.0

- **Areas:** 24 checks across Health, Time, Wealth, Travel, Lifestyle, Goals, Inbox, Relationships and Personal admin (13 new).
- **Four levels:** Off, Observe, Propose and Auto. Auto is only possible for the three reversible, internal organising checks.
- **Reasons:** each check shows its reasoning, its source ("the price history recorded on each subscription") and its limitations ("a rise nobody recorded isn't known").
- **No new Auto without the owner:** no check was switched to Auto. Turning one on needs a recent sign-in and a confirmation.
- **Carried over:** Sprint 08's trusted checks carry over as Auto.

List: `AUTOMATION.md`.

## 4. Connections Centre

`#/connect`, built from `js/hq/integrations.js`, covers Gmail, Google Calendar, Apple Health, Chase, Fidelity, Vanguard, Robinhood, Coinbase, Venmo, SimpleFIN and Anthropic. For each it shows:
- status, capabilities, last sync and last error;
- how often it syncs and what's covered now;
- permissions, the manual action, reconnect and disconnect;
- the import alternative, and evidence.

Each provider is classed as implemented, synthetic-tested, live verified (owner only) or externally blocked. The blocked ones are Chase, Fidelity, Vanguard, Robinhood and Venmo (no personal APIs), and Coinbase (API key; connector not built). Only official routes are used; no bank credentials, no scraping. `INTEGRATION_MATRIX.md`.

## 5. Financial intelligence

Already present from Sprints 07–08 and extended now:
- categorisation from your own history and merchant normalisation;
- transfer and card-payment detection (new; marks `kind` with a reversible op);
- subscription and price-rise alerts (new, from recorded price history);
- unusual spending (new, against your own months);
- refund matching (new) and loan repayment matching (new);
- Venmo import and matching, and duplicates (`dupOf`, nothing deleted);
- cash-flow projection and expected bills;
- balance freshness and completeness;
- net-worth history;
- personal versus business;
- currency conversion only with a rate you entered (never invented);
- reconciliation.

Nothing initiates a transaction, trade or transfer; every integration is read-only.

## 6. Travel intelligence

- **Readiness** (`js/hq/readiness.js`, tested): getting there, somewhere to stay every night (overnight legs count), confirmations, check-in and boarding passes, passport and identity documents, preparation, packing, itinerary clashes, what lands at home during the trip, costs (estimates labelled; unconverted currencies flagged) and shared costs, and the time-zone gap. "Not recorded" is never failure, and nothing is scored.
- **New checks:** check-in and expiring travel documents.
- **Travel Mode** (Sprint 07) gains "keep offline on this device". The offline itinerary has a privacy choice (times and places, or also addresses and phones), is never sensitive, and expires on its own.
- **The Overview** shows a trip card when a trip is within 14 days or under way.
- **Limitation:** there's no live flight status (it would be invented without a provider).

## 7. Notifications

- **Topics:** travel, money and automation (inheriting your Ash HQ setting). Covered: commitments, bills and renewals, loans, reimbursements, trips and preparation, conflicts, expiring documents, failed syncs and failing jobs, automations needing review, and the existing briefings.
- **Rules** as before: priority, quiet hours, dedupe, categories and frequency.
- **New:** snooze (up to 14 days), a delivery history, combined alerts (three or more in a topic become one), discreet titles by default, and links to the record.

## 8. Ask Ash

New tools, each behind the existing "What Ash may see" categories:
- `attention`: what needs attention today, from Autopilot's findings;
- `spending_change`: this month against last, with a like-for-like figure;
- `travel_conflicts`;
- `week_ahead`: booked hours, open time and tasks with estimates.

Existing tools cover trip prep, subscriptions, who owes you and goals. Answers come with links to the records, built from what the tools returned (internal addresses only), never from the model's text. Health and private records are never sent; a test caught and fixed a leak path.

## 9. Overview

- **Order:** Today (timeline and priorities), Needs you and Coming up first.
- **Departments:** below, one line per department ("Health · 3/8 goals hit · 162.6 lb · no water yet") that opens to its widgets. Widgets render only when opened, and the choice is remembered per device (Health open on desktop, all folded on phones).
- **Quick actions** you configure, under the greeting.
- **Contextual trip card.**
- **No repeats:** the Morning briefing widget and money items already in Needs you no longer appear twice.
- **Layout:** Customize still offers your own single grid. iPads in portrait keep two columns.

## 10. PWA

- **Install:** `id` and shortcuts.
- **Offline:** page (service worker), itinerary and entry. Saves made offline or after the session ends wait in the page with a clear status and are sent on reconnect or sign-in. Network recovery refreshes the page after waiting saves are sent.
- **Sensitive data:** nothing sensitive is cached (the service worker keeps only the offline page's script).
- **Apple specifics:** see the addendum below.
- **Testing:** on Chromium device profiles (WebKit couldn't be installed here); no real-device claims.

## 11. Performance and reliability

Measured with 27,366 invented records (`PERFORMANCE_REPORT.md`). Three fixes:
1. **A bug:** big automation runs lost part of their history. They're now split into complete entries, in one write.
2. **Compression:** gzip for the state read and static files (5.6 MB → 394 KB).
3. **Calendar lookups:** a fast path for one-off events. Sign-in to a drawn Overview went from 3.6 s to 1.7 s.

Also measured: repeated automation makes no writes; idle scheduler ticks make no writes; restarts shut down cleanly; a session expiring mid-edit keeps the change; offline conflicts go to the Action Center as before. Measured but left: whole-file writes on the local file store, and money checks recomputed per draw.

## 12. Interaction

- **Editors:** Checklist and Plan editors replace plain forms. "Add and start another" on new records.
- **Settings** shows one group at a time: 13,724 → 4,068 px.
- **Touch targets:** fixed after an audit.
- **Health log dialog:** reviewed on phone and left as is (it already meets the bar).
- **Travel:** readiness and the offline copy.
- **Wealth:** de-duplicated alerts.
- **Bugs found on the way:** the achievement toast was 120 px tall and untappable on phones (a class-name collision), the Export list's Travel choice had no label, and the Connections Centre said "1 payments" (counts there now use the singular for one; tested).

## 13. Security

See the Sprint 09 section of `SECURITY_REGRESSION_REPORT.md`. Nothing was changed in:
- production records, Google connections, authentication, MFA, passkeys and encryption keys;
- backup and restore.

Migrations are backwards-compatible and tested on scratch data (`MIGRATION_RESTORE_REPORT.md`). No new external permission was granted, and no autonomous action was enabled. Nothing sends, books, buys, cancels, invites, trades or transfers money.

## 14. How the work went

Seven checkpoints, each pushed only after `npm test`, smoke and browser checks:
1. engine and review fixes;
2. Autopilot 2.0;
3. Connections Centre;
4. notifications, Ask Ash and Travel;
5. Overview, saving and editors;
6. Settings, touch and the export label;
7. performance, the Apple addendum, tests and docs.

**Blocked:**
- WebKit's download hosts aren't allowed in this environment.
- Real-device and live-account verification need the owner.

## Apple addendum

Implemented without native code or a developer account:
- Shortcuts and Siri actions that confirm with one tap;
- Share Target (where supported);
- camera capture for documents;
- haptics where offered, and the app icon badge;
- iOS and standalone detection, landscape safe areas and keyboard-aware layout;
- iPad portrait layout.

The assessment of an enhanced PWA, a native wrapper and a SwiftUI companion is in `APPLE_INTEGRATION_ROADMAP.md`. It recommends the PWA plus a small companion app only when HealthKit background delivery, widgets or hands-free Siri are wanted. `IOS_COMPATIBILITY_REPORT.md` marks every item as implemented, simulated, needing a real device, or a platform limit.

## Honest limitations

- **Not verified live or on devices:** no live verification of any integration (synthetic only), and no real-device or WebKit testing.
- **Not built:** there's no live flight status; a Coinbase API connector isn't built; there's no token-based hands-free logging API or Ash HQ calendar feed (both are owner decisions).
- **Performance:** the local file store is slow for many sequential writes (production uses Postgres), and a throttled phone takes about 1 s to draw the Overview with 27k records.
- **Autonomy:** a check set to Auto changes things by itself (logged and undoable), so a wrong category could go unnoticed until you look.
- **Audit:** no independent penetration test.
