# Native companion: foundation (Sprint 11 §29)

**Status: a foundation, not an app.** No Xcode project was created, nothing was compiled, and nothing was tested on an iPhone, iPad or Apple Watch. No Apple Developer membership was bought or is needed for anything that works today. Everything below marked *works today* runs against the live Ash HQ server with no native code. Everything marked *native* is a design that would need Xcode, a device and (for distribution) a paid Apple Developer account, which is the owner's decision.

## What works today (no native code)

| Need | How | Where |
|---|---|---|
| Install on the home screen, offline page, badges, share sheet, camera, haptics | The PWA (Sprint 09 Apple addendum) | `manifest.webmanifest`, `sw.js`, `js/hq/ios.js` |
| One-tap actions from Shortcuts or the Action button | `#/do?a=…` links (always a one-tap confirm, nothing destructive) | `js/hq/ios.js` |
| Apple Health into Ash HQ | Health Auto Export → `POST /api/ingest` with an upload token | Settings → Apple Health |
| **Today at a glance for a widget or Shortcut** | `GET /api/companion/v1/glance` with a companion key (scope *glance*) | Devices & sessions → Shortcuts, widgets and apps |
| **Capture from a Shortcut, Siri or the Action button** | `POST /api/companion/v1/capture` with `{"text": "…"}` (scope *capture*) | same |
| Offline edits that survive closing the app | The durable outbox (Sprint 11 §28) | `js/hq/outbox.js` |

### Companion keys (`server/companion.mjs`)
- Made on the Devices page after a recent sign-in, **shown once**. Ash HQ stores only a keyed fingerprint (`vault.domain("companion")`), as it does for sessions.
- Each key has only the scopes you tick. **glance** returns counts: tasks due, tasks overdue, the time of the next event, events left today and captures waiting. It never returns titles, names, places, amounts or health, so it's safe on a lock screen. **capture** writes one capture to the inbox, labelled with the device, and nothing else.
- 60 requests a minute per key; revoking a key stops it at once; issuing and revoking are in the security activity log (never the key). Both routes answer 401 without a key and 403 for a scope the key doesn't have.

### Shortcut recipes (owner guide)
1. Ash HQ → Privacy & security → Devices & sessions → *Shortcuts, widgets and apps* → name it ("iPhone Shortcut"), tick what it may do → **Make a key** → copy it (it's shown once).
2. **Capture**: in Shortcuts, *Ask for Input* (Text) → *Get Contents of URL* `https://<your Ash HQ>/api/companion/v1/capture`, Method **POST**, Headers `Authorization: Bearer <key>`, Request Body **JSON** `text` = the input → *Show Notification* "Captured". Assign it to Siri ("Capture to Ash") or the Action button.
3. **Glance**: *Get Contents of URL* `…/api/companion/v1/glance` with the same header → *Get Dictionary Value* `tasksDue`, `overdue`, `nextEventAt` → *Show Result*, or feed a widget app that runs Shortcuts.
4. Lost the phone? Revoke its key on the Devices page.

## Native companion (design only)

### Architecture
- **SwiftUI app** talking only to the scoped APIs: companion keys for glance and capture; for anything broader, a future *device authorization* (below). There are no embedded secrets, API keys or server credentials in the app: every key is made by the owner for that device, kept in the **Keychain** (`kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`), and revocable.
- **Device authorization (future):** the app shows a short code, the owner approves it on the Devices page (after a recent sign-in), and the server issues a device key with chosen scopes. This is the same model as companion keys, with pairing instead of copy-paste. Only a new scope such as `read:tasks` would widen access, and it would be listed and revocable.
- **Face ID** gates opening the app when the owner chooses; the key never leaves the Keychain.
- **Offline:** the same rules as the web outbox. Queued writes carry the server version they're based on and never overwrite a newer one.

### iPhone features and the path for each
| Feature | Path | Status |
|---|---|---|
| Home / Lock Screen widgets | WidgetKit timeline from `glance` (counts only) | native; `glance` works today |
| Quick capture, Siri, App Intents | `CaptureIntent` → `capture`; `GlanceIntent` → `glance` | native; both APIs work today (Shortcuts can already do this) |
| Share extension | Shares text or URLs to `capture` | native; the PWA share target works today |
| Notifications | Web Push already works for the PWA; native would use APNs through the server | web: works; native: design |
| Camera / documents | The PWA's `cameraButton` and document upload | works today (web) |
| Live Activities (a trip day, a running timer) | ActivityKit, fed by a future scoped `activity` endpoint | design only |
| Apple Watch | A glance complication from `glance`; capture by dictation to `capture` | exploration only |

### HealthKit evaluation
- **Source precedence:** Apple Health data keeps arriving through the existing ingest (Health Auto Export); a native HealthKit reader would replace that route rather than add a second one, so no day is counted twice. Manual entries keep winning where they exist (Sleep stays manual-only by default; Apple nights fill only days with no logged sleep, as today).
- **No unrelated data:** only the types Health already uses (steps, active energy, workouts, weight, optionally sleep) would be requested, each explained on iOS's permission sheet. Nothing else (heart records, reproductive health, clinical records) is requested.

### Calendar and Reminders
| Need | Web (today) | Shortcut | Native | Unavailable |
|---|---|---|---|---|
| Show Apple Calendar events in Ash HQ | ICS subscription (read-only) | — | EventKit read | — |
| Add an Ash HQ event to Apple Calendar | Download `.ics` | *Add New Event* from `glance` data (times only) | EventKit write, only with explicit permission | Silent writes: never |
| Reminders | — | *Add New Reminder* from a capture | EventKit reminders, with permission | — |

### What the owner would need to decide before any native build
1. Whether to join the Apple Developer Program (paid) for TestFlight or App Store distribution. A personal build to one's own phone through Xcode is possible without it, but expires after 7 days.
2. Which scopes a device may ever hold beyond *glance* and *capture*.
3. Whether a native HealthKit reader should replace Health Auto Export.

Nothing in this document has been claimed as compiled, installed or tested on Apple hardware.

## Sprint 12 update

### Fixed first: credentials
- **Revocation is atomic.** Creating, using and revoking a companion key is one locked read-modify-write
  (`server/credstore.mjs`), so a key revoked on one server worker stops at once on every worker, and a use that races
  a revocation can't write the key back. Regression tests: `test/s12creds.test.js` (two workers, file store and
  Postgres).
- **Rate limits hold across workers** (the counter lives with the key) and a 429 says when to retry (`Retry-After`).
- The existing API is unchanged: `GET /api/companion/v1/glance` (counts only) and `POST /api/companion/v1/capture`
  (one capture), bearer key, scoped, revocable, stored as a fingerprint.

### Shortcuts setup (what works today, no native code)
1. Settings → Apple → **Companion keys** → *Add a key*. Choose only the scopes the Shortcut needs (glance, capture).
   The key is shown once.
2. In Shortcuts: **Get Contents of URL** → `https://<your Ash HQ>/api/companion/v1/capture`, method POST, header
   `Authorization: Bearer <key>`, JSON body `{ "text": "<Shortcut Input>" }`. Add it to the Share Sheet to capture
   from any app.
3. Glance for a widget app (Scriptable, Widgy or similar): GET `/api/companion/v1/glance` with the same header. The
   answer is counts only (`tasksDue`, `overdue`, `eventsLeft`, `nextEventAt`, `capturesWaiting`), safe for a Lock Screen.
4. Lost the phone? Revoke that key in Settings; it stops everywhere immediately. Other keys keep working.

### `#/do` actions
`#/do?a=water|weight|workout|food|expense|task|habit|capture` open Ash HQ at a one-tap confirm (Shortcuts "Open URL"); nothing
destructive, nothing sent.

### Native SwiftUI project: not built
No native project was created in Sprint 12. This environment has no macOS or Xcode, so Swift code could not be
compiled or run, and an uncompiled project would be unverifiable. Widgets, App Intents, Siri, Share Sheet extensions,
HealthKit, Apple Watch and Live Activities remain **designs** (above), not implementations. A native build needs a
Mac with Xcode; a free Apple ID can sideload to your own devices for 7 days at a time, and the paid Apple Developer
Program is needed only for TestFlight or the App Store. Nothing was purchased.
