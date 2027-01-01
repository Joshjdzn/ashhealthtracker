# Offline architecture

| Layer | What it holds | Where | Rules |
|---|---|---|---|
| Browser copy | A read-only copy of your data, private groups only if allowed on this device | IndexedDB (`app.js` `saveCopy`) | Switch off in Privacy & security; cleared by "Sign out and clear this browser" |
| Travel offline copy | Non-sensitive fields of upcoming trips | `ash.offline.v1` (`travelready.js`) | Expires; removed on sign-out, cancellation or privacy change |
| Capture queue | Captures not yet confirmed by the server | `ash.capq.v1` (`capq.js`) | 14-day expiry; failed ones kept with Try again |
| **Outbox (Sprint 11)** | Record saves made offline | `ash.outbox.v1` (`outbox.js`, wired in `app.js`) | One entry per record; at most 200; 7 days; private groups only if allowed; cleared on sign-out; Personalize → Offline on this device |
| Service worker | The offline page only | `sw.js` | Never caches API responses |

**Sync:** every queued save carries the server version it was based on (`_base`). A record changed elsewhere is refused (409), and your edit is kept as an Action Center conflict to apply or let go. It's never silently overwritten. A save that landed but whose reply was lost counts as saved when the server's copy already matches it.
