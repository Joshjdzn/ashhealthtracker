# Apple integration roadmap

Where Ash HQ can go on Apple devices beyond what a web app allows, and which route is best. No Apple Developer account was needed or used for Sprint 09, and nothing here has been started.

## The three routes

| | 1. Enhanced PWA (today) | 2. Native wrapper (e.g. Capacitor around the existing web app) | 3. SwiftUI companion app (alongside the web app) |
|---|---|---|---|
| What it is | The current web app, installed from Safari | The same web code in a native shell, published through the App Store or TestFlight | A small native app for the things only native code can do; the web app stays the main place |
| Apple Developer Program | Not needed | Needed ($99/year) | Needed ($99/year) |
| HealthKit (read and write directly) | No (Health Auto Export / Shortcut as now) | Yes, through a plugin | Yes, first-class, including background delivery |
| Widgets, Lock Screen, Live Activities | No | Possible, with native extensions (Swift anyway) | Yes, first-class |
| Siri and App Intents | Shortcuts "Open URLs" + confirm (built this sprint) | Possible, with native code | Yes, first-class: hands-free "log 500 ml" |
| Share Sheet (share *to* Ash HQ) | No on iOS (Web Share Target isn't supported) | Yes (share extension) | Yes |
| Push notifications and badges | Yes, iOS 16.4+, installed app only | Yes (APNs) | Yes (APNs) |
| Offline | Opt-in itinerary (built) | Better storage options | Native storage, background refresh |
| Calendar and Reminders (EventKit) | No | Via plugins | Yes, with your permission |
| Face ID | Through passkeys (built) | Passkeys, plus app lock | Passkeys, plus app lock |
| Maintenance | One codebase, no review process | One main codebase; plugins and the shell need updating with iOS releases; App Store review | A second codebase (Swift), kept small; App Store review |
| Security | Same as today; nothing new to store on the phone | The web code runs in a native shell; keys in the Keychain; plugin supply chain to watch | Small, auditable surface; Keychain; data can stay on the server with a narrow API |

## Recommendation

**Stay a PWA as the main app, and add a small SwiftUI companion only when the owner wants what needs native code.** The strongest cases are HealthKit background delivery (replacing the export app), widgets and hands-free Siri logging.

- A wrapper (route 2) still needs Swift for the valuable parts (widgets, App Intents, HealthKit background delivery). It adds App Store release cycles for the whole app, and puts a second runtime around code that already works well in Safari.
- A companion (route 3) keeps the web app as the single place for everything, and keeps the native part small (log, glance, sync health). It would talk to Ash HQ through a narrow, token-scoped API that the owner creates and can revoke in Settings, like today's upload tokens.

## Decisions that need the owner

1. **Enrol in the Apple Developer Program** (paid): only if a native app is wanted.
2. **A token-based quick-logging API** for hands-free Siri without opening Ash HQ. It would be a new outside permission: a token that can write water, weight, expenses and tasks. It should be created by the owner, limited to those kinds, revocable, logged, and off by default. Today's `#/do` actions avoid the need by asking for a tap.
3. **A private calendar feed** (`webcal://…` with a secret address) so Apple Calendar shows Ash HQ's events without Google. It would be a new outside-facing link: read-only, revocable, and respecting private groups.
4. **Allowing WebKit's download hosts** in the development environment (`cdn.playwright.dev`, `playwright.download.prss.microsoft.com`), so Safari's engine can be tested here. Real-device checks still need the owner's iPhone.

## Steps, in order

1. On the owner's iPhone: install from Safari, allow notifications, try the Shortcuts actions, keep one trip offline, scan a document. Note anything that feels off (the keyboard, safe areas, haptics).
2. If hands-free logging is wanted: decide on decision 2, then build the scoped token API (server only, tested like `/api/ingest`).
3. If a native app is wanted: enrol, then start a SwiftUI companion with HealthKit (read: steps, workouts, weight; sleep only with the existing opt-in), App Intents (water, weight, habit) and one widget (today's rings and the next event), all through the scoped API.
