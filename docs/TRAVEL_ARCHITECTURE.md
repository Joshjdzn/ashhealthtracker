# Travel architecture (Sprint 07)

Travel is its own department (accent `--a-travel`, shortcut **V**). Earlier, trips lived in Lifestyle with their bookings as a list inside each trip; those lists are moved to records the first time a trip is opened (below).

## Records

| Kind | What it holds | Privacy group |
|---|---|---|
| `trip` | Name, dates, status (idea, planned, booked, active, done, cancelled), destinations, purpose, travellers (`with`, People ids), budgets (total and personal), currency, home and destination zones, cover, tags, itinerary items, packing list (quantity, who, bag), preparation list, highlights, reflection, lessons. | travel |
| `reservation` | One booking: type (flight, lodging, train, bus, ferry, cruise, car, transfer, activity, attraction, dining, concert, event, other), status, payment state, confirmation, provider, segments (legs with zones, carrier, number, seat), check-in/out, costs (estimate, actual, payments), who paid and the split, cancellation terms. | travel |
| `place` | A place on the trip: category, notes, a link out. No coordinates are invented: "Open in maps" is a link, with a privacy note. | travel |
| `travelkit` | A reusable packing or preparation template (items can be per day). | travel |
| `expense` | A trip cost not tied to a booking (with a split). Shared with Wealth. | finance |
| `peer` | A repayment or payment between people (Venmo, Zelle, cash…). Shared with Wealth. | finance |

HQ settings: `hq.travel` (`cleanTravel`) holds Travel Mode (which trip, what the Overview shows). It's presentation only.

## Modules

- `js/hq/travel.js` (pure, tested in `s7travel`): zone conversion (`zonedToUtc`, `utcToZoned`, `validTz`, `zoneGap`), leg times and connections (short = under 45 minutes, a stated rule, not an airline's), `resWindow`, trip length and state, countdown, grouping, the itinerary builder (days, ideas, outside the dates), conflicts, packing and preparation progress, automatic checks (booked, confirmed, packed, boarding pass, passport valid six months after return), booking progress, deadlines, trip money, travel statistics, default kits, packing suggestions, migration.
- `js/hq/travelview.js`: the Travel dashboard, My trips, the trip workspace with a registry of tabs, and the trip editor.
- `js/hq/resedit.js`: reservation cards (boarding-pass legs, stay card, car card) and the reservation editor (type tiles first, leg editors, split editor, live preview, duplicate warning).
- `js/hq/tripplan.js`: the tabs: itinerary (drag between days, Move menu, home time per item, calendar preview that creates Ash HQ events and never sends anything to Google), money (estimated vs actual, categories, per day, shares, balances, repayments, bank matches), packing, preparation, places, documents, travellers, memories; Travel Mode.
- `js/hq/travelmore.js`: sharing, Destinations, Travel money, templates, wallet, history, and the Overview's Travel widget.
- `js/hq/bookings.js`: bookings read from email (flights with legs and airport zones, stays, trains, buses, cars, tables, tickets, changes and cancellations). It only proposes: the Inbox shows create, update or cancel with what's uncertain, and nothing changes until the owner chooses.
- `js/hq/share.js`: building a share from ticked parts, cleaning it again on the server, and rendering it as `.ics`, text, print or a page.

## Migration

`migrateTrip` turns an old trip's `reservations` list into `reservation` records with stable ids (`mig_<trip>_<row>`), so running it twice gives the same records. It runs once per trip, when the trip page mounts, and marks `migratedAt`. The old list is left on the trip so nothing is lost.

## Sharing

A share is a frozen copy of the ticked parts, never a live view. Parts: day-by-day plan, bookings and where you're staying (on by default); confirmation numbers, packing list, shared costs summary and highlights (off by default). Confirmation codes, private notes, other trips and other people's packing stay out unless ticked (`s7share`). A link needs a recent sign-in and an explicit confirmation. It's stored sealed in meta `shares` with a keyed fingerprint of the token (`vault.domain("shares")`), expires (1, 3, 7, 14, 30 or 90 days; 7 by default), can be revoked, is served at `/s/<token>` with `default-src 'none'`, `noindex` and `no-referrer`, and isn't in backups, so a restore can't revive a revoked link. There is no public trip page beyond a link the owner creates.

## On the calendar and elsewhere

- Calendar: reservations are a layer (Bookings): flight and train legs at their local times converted to the device's clock, stays across their nights, pick-up and drop-off for cars (`resItems` in `calitems.js`).
- Overview: the Travel widget shows Travel Mode during a trip and a countdown, booking and packing progress before one.
- Briefings: `travelSection` in `briefing.js` (only when a trip is within three weeks or under way).
- Ask Ash (when Travel is allowed): trips with booking names, times and statuses, preparation left, packing progress and budget against recorded costs. Never confirmation codes, seats, notes, travel documents or passport checks (`s7ask`).

## Honest limits

- No live flight status, prices, maps, coordinates, distances or travel times are fetched or invented.
- Booking detection reads emails already synced; it proposes and never acts.
- Time zones come from what the owner or the email said; a missing zone is reported as unknown, not guessed (connections say "time zone missing").
