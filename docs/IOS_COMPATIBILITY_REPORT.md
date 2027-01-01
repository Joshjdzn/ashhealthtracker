# iPhone, iPad and Mac compatibility report (Sprint 09)

Ash HQ is an installable web app (PWA). This report says what works on Apple devices, how each part was checked, and what a web app can't do. Each item is marked with how it was verified:

- **Implemented**: in the code and covered by tests.
- **Simulated**: checked in Chromium with Apple device profiles (iPhone SE, iPhone 15 Pro, iPhone 15 Pro Max landscape, iPad Mini, iPad Pro 11 portrait and landscape). These emulate the screen size, pixel density, touch and the Safari user agent. They are **not WebKit**.
- **Real device**: checked on an actual iPhone or iPad. **Nothing in this sprint was verified on a real device**, and no claim is made that it was.
- **Platform limit**: a web app can't do this on iOS; see `APPLE_INTEGRATION_ROADMAP.md`.

**WebKit testing:** Playwright's WebKit build couldn't be installed in this environment. Its download hosts (`cdn.playwright.dev`, `playwright.download.prss.microsoft.com`) aren't allowed by the sandbox's network settings. If the owner allows those two hosts for the development environment, the same script (`ios9.mjs`) can run under real WebKit. Safari-specific behaviour (the keyboard, the Dynamic Island area, haptics, badges, home-screen standalone mode) still needs a real device.

## Matrix

| Area | What Ash HQ does | Status |
|---|---|---|
| Install to home screen | Manifest (`id`, standalone, portrait, icons, Apple touch icon, `apple-mobile-web-app-capable`, black-translucent status bar); opens full screen | Implemented; simulated (standalone detected through `navigator.standalone`; Chromium ignores display-mode emulation) |
| Safe areas and the Dynamic Island | `viewport-fit=cover`; the shell, dialogs, tab bar and offline notice use `env(safe-area-inset-*)`; landscape side insets added this sprint | Implemented; simulated layouts (Chromium reports zero insets, so inset values themselves need a real device) |
| Keyboard | While the keyboard covers part of the screen (visual viewport), the tab bar steps aside, sheets fit above the keyboard and a focused field scrolls into view | Implemented; **real device needed** (Chromium can't emulate the iOS keyboard; a window resize isn't the same thing) |
| Touch targets | 40–44 px hit areas for summaries, link buttons, header links, switches and chips on touch screens; 16 px inputs (no zoom on focus) | Implemented; audited at 390 px (simulated) |
| Navigation and sheets | Bottom tab bar on phones and iPads in portrait; sheets with swipe to dismiss; page transitions (Sprint 08) | Implemented; simulated on all six profiles (no sideways scroll, no console errors) |
| iPad layouts | Portrait keeps Today and Needs you side by side (changed this sprint); landscape uses the desktop sidebar | Implemented; simulated |
| Light and dark | Follows the system ("System" theme) and keeps the status-bar colour in step (`theme-color`) | Implemented (Sprint 05); simulated |
| Haptics | A light tap when you tick or save something. Android: vibration. iOS 18+: the tick Safari gives when a switch control changes (no other haptic API exists on the web). Per-device switch in Settings → General | Implemented; the hook is tested (a tap on Confirm produced one haptic call); **real device needed** for the feel |
| Passkeys (Face ID, Touch ID) | Sign-in with passkeys (Sprint 06, SimpleWebAuthn) | Implemented (Sprint 06 tests); real-device use is up to the owner |
| Push notifications | Web Push with deep links to the record; iOS 16.4+ delivers them only to the home-screen app with permission | Implemented (Sprint 04); real device needed |
| App icon badge | Unread notification count through `navigator.setAppBadge` (iOS 16.4+ installed app with notifications allowed) | Implemented; real device needed |
| Shortcuts and Siri | `#/do?a=water&ml=250` and seven more actions for Apple Shortcuts' "Open URLs". Opening one shows what it will do and one tap confirms. The list with copy buttons is in Settings → General | Implemented; tested (`s9ios`); simulated end to end (water, habit, expense, refused and unknown actions) |
| Home-screen quick actions (long-press) | Manifest `shortcuts` (Capture, Log today, Calendar, Travel) | Implemented. iOS doesn't show manifest shortcuts (platform limit); Android and desktop Chrome do |
| Share Sheet (share *to* Ash HQ) | Manifest `share_target`: shared text or links become a capture to confirm | Implemented; simulated. **iOS Safari doesn't support Web Share Target** (platform limit); works on Android and desktop Chrome |
| Camera capture | "Take a photo" in the document editor and a "Scan a document" quick action (`capture="environment"`); iOS also offers Take Photo in the file picker | Implemented; simulated (button shown; the camera itself needs a real device) |
| Offline | Opt-in offline itinerary for one trip (non-sensitive fields); the service worker shows it when a page can't load; reconnecting reloads | Implemented; simulated offline in Chromium (page shown, reconnect works) |
| Queued entry and sync status | Saves made offline or after the session ends wait in the page, the status says so, and they're sent when possible; leaving with unsent changes asks first | Implemented; simulated (both flows, data confirmed on the server) |
| Time zones | Trip readiness shows the home/destination gap; itinerary times are local to each place; overnight legs say which day they land | Implemented; tested (`s9travel`) |
| Cached sensitive data | The service worker caches no data; only the offline script. The offline copy leaves out confirmation codes, costs, documents, people and notes, and is removed on sign-out, after the trip, or when the trip is deleted, cancelled or made private | Implemented; tested |

## Apple Health

Nothing changed in how Apple Health data arrives or is calculated this sprint. It still comes in through Health Auto Export or the iOS Shortcut with an upload token (`/api/ingest`). Sleep still arrives only when switched on. New this sprint: a `healthsync` check tells you (Observe level) when Apple Health hasn't sent anything for three days. It never changes health data. See the roadmap for what a native app could add.

## Calendar and Reminders

Apple Calendar can show Ash HQ's events today by subscribing to a Google Calendar that Ash HQ writes to, or by importing an `.ics` file. A private subscription feed published *from* Ash HQ would be a new outside-facing link with its own secret address, so it's left for the owner to decide on (roadmap). Reminders has no web API; Shortcuts can add a Reminder and open an Ash HQ address in the same shortcut.

## How it was checked

`ios9.mjs` (in the archive's evidence) signs in on a throwaway server with invented records on six Apple device profiles. For each it checks the layout (no sideways scroll, the right navigation), a Shortcuts action confirmed with a tap, and no console errors. On the iPhone 15 Pro profile it also checks:
- the habit action, including "already done today";
- an unknown action, which is refused;
- the expense action, which opens the editor prefilled;
- the Share Target;
- the Settings card;
- the camera button in the document editor;
- the haptics hook;
- the offline page.

Screenshots are in `screenshots/mobile/ios-*`.
