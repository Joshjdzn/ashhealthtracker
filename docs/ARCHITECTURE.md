# Ash HQ architecture (as of Sprint 09)

One owner, one Railway service, no build step. Deeper references: `TRAVEL_ARCHITECTURE.md`, `WEALTH_ARCHITECTURE.md`, `BACKGROUND_AUTOMATION.md`, `DATA_ENCRYPTION.md`, `SECURITY_AUDIT.md` and `RECORD_LINKING.md`.

```
 Browser / installed app (PWA)                          Railway service (Node, no framework)
 ┌──────────────────────────────────────┐   HTTPS      ┌───────────────────────────────────────────────┐
 │ index.html + js/*.js + css/*.css     │ ───────────▶ │ server.mjs → server/app.mjs (routes)          │
 │  render(): PAGES[page].render(ctx)   │  session     │   authcore/authflow (sessions, 2FA, passkeys) │
 │  ACTS / FORMS / panels (js/hq/*)     │  cookie      │   jobs.mjs  ── scheduler + leases ──┐         │
 │  save queue (offline, signed out)    │ ◀─────────── │   autopilotsvc.mjs (checks, apply, undo)      │
 │  sw.js: push, offline page           │  gzip state  │   notify.mjs + notify-ap.mjs (alerts)         │
 │  localStorage: theme, offline copy   │              │   assistant.mjs (Ask Ash tools)               │
 └──────────────────────────────────────┘              │   connections (Google, SimpleFIN, ICS, Apple) │
                                                       │   vault / sealext / sealrec (encryption)      │
                                                       │   backup.mjs (snapshots, sheet, off-site)     │
                                                       │            │                                  │
                                                       │            ▼                                  │
                                                       │   db.mjs: Postgres (items, days, meta, ext,   │
                                                       │   snapshots, photos, blobs, leases) or a file │
                                                       └───────────────────────────────────────────────┘
```

## Layers

- **Storage (`server/db.mjs`).** JSONB tables on Postgres, or one JSON file locally, with the same interface. Sprint 09 added `putItems` (all or nothing: one transaction on Postgres, one write with rollback on the file store) and leases (`lease`, `releaseLease`, `leaseInfo`). Encryption wrappers sit on top: `sealrec` for records (when switched on) and `sealext` for sensitive ext collections (always); code above them never changes.
- **Data protection (`server/backup.mjs`, `server/protect.mjs`, `scripts/predeploy.mjs`, `scripts/recover.mjs`).** Rollback points with fingerprints and tiered retention, keep-newer restores, verification by isolated restore, integrity checks, weekly recovery rehearsals, the encrypted off-site archive (sealed to a recovery key, stored by the Google Sheet script) and Railway's pre-deploy gate. See `docs/BACKUP_AND_RECOVERY.md`.
- **Server (`server/app.mjs`).** Routes after the sign-in check, a cross-site refusal for cookie writes, and `recent()` for sensitive changes. It starts the connection syncs, the notification checks, backups and (Sprint 09) the job engine. `server.shutdown()` stops all of it in order for redeploys.
- **Background work (`server/jobs.mjs`).** Scheduled and after-sync jobs with leases, state in meta, sealed history, backoff, recovery, pause, simulate and dry runs. The Autopilot job is its first user (`BACKGROUND_AUTOMATION.md`).
- **Logic shared by page and server (`js/hq/*.js`, pure).** The record schemas (`records.js`), the money maths (`money.js`), travel (`travel.js`, `readiness.js`), the Autopilot checks (`autopilot.js`) and the integration catalogue (`integrations.js`). The server imports the same files the browser runs, so a rule has one implementation.
- **Page (`js/app.js`, `js/views.js` for Health, `js/hq/*` for the rest).** Pages are HTML strings. Actions are delegated through `data-act` and forms through `data-form`, with no inline handlers. The save queue counts every save until the server confirms it; offline or signed-out saves wait in the page.
- **Service worker (`sw.js`).** Push notifications with deep links, and an offline page used only when navigation fails. It caches only the offline page's script, never data.

## Sprint 09 additions at a glance

| Area | Server | Page |
|---|---|---|
| Automation | `jobs.mjs`, `autopilotsvc.mjs`, `/api/automation*` | `autopilotview.js` (status, levels, runs, review, undo) |
| Connections | existing services' status | `integrations.js` (catalogue), `connectcentre.js` (`#/connect`) |
| Notifications | `notify-ap.mjs`, snooze, delivery history | `notifyview.js` |
| Ask Ash | tools `attention`, `spending_change`, `travel_conflicts`, `week_ahead`; record links | `askview.js` link chips |
| Travel | — | `readiness.js` (pure), `travelready.js` (readiness card, trip card on the Overview, offline copy) |
| Overview | — | department summaries, quick actions, context cards (`R.ovContext`), `R.shownNeeds` dedupe |
| Saving | 401 handed to the page | save queue keeps signed-out saves; Offline state; reconnect catch-up |
| Editors | — | `listedit.js` (Checklist, Plan), "Add and start another" |
| Settings | — | groups (`SETTINGS_GROUPS` in `views.js`) |
| Apple | manifest `id`, `shortcuts`, `share_target` | `ios.js` (Shortcuts actions `#/do`, haptics, badge, camera, keyboard, platform classes) |
| Performance | gzip for state and static files | `eventsBetween` fast path |

## Rules that hold everywhere

- Missing isn't zero; estimates are labelled; facts are stored and the rest is calculated.
- Your day ends at 3 AM (`ownerDay`, `todayKey`).
- No outside action (send, pay, book, cancel, invite, trade, transfer) without an explicit confirmation each time; Autopilot changes only `SAFE_FIELDS`.
- Private groups stay out of off-site copies and Ask Ash unless allowed; credentials never leave the vault.
