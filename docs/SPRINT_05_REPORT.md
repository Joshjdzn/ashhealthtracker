# Sprint 05: experience transformation

Goal: make Ash HQ feel like a living, personal operating system (a command center that acts on real records, motion that explains change, a map of your life, plain-words scheduling, capture, briefings, richer money views, a better inbox and personalization) without adding infrastructure or touching the deployment, the data, authentication, encryption or the integrations activated next.

Design and motion reference: `docs/DESIGN_SYSTEM.md`.

## Results

| # | Milestone | Status |
|---|---|---|
| M1 | Premium design system | Done |
| M2 | Central animation engine | Done |
| M3 | Living command center | Done |
| M4 | Health experience | Done, with limits (below) |
| M5 | Ash Life Map | Done |
| M6 | Goal system | Done |
| M7 | Calendar | Done; touch drag not added (below) |
| M8 | Quick capture and personal inbox | Done (deterministic; no AI) |
| M9 | Morning briefing, evening review, weekly review | Done |
| M10 | Financial visualizations | Done |
| M11 | Advanced inbox | Done |
| M12 | Personalization | Done |
| M13 | Mobile | Done |
| M14 | QA and regression | Done (no live external tests) |
| M15 | Extra improvements | Done (listed below) |

Checks at the end: `npm test` 499 passing (483 at the start of the sprint); `npm run smoke`, `--connected` and `--large` all pass at 1440, 1280, 390, 360 and 430 wide in both themes; browser interaction scripts for every new surface pass (details under M14).

Nothing was added to the infrastructure: no new services, databases, subscriptions, sign-in systems or build step. Records, backups, auth, encryption and the connectors are as they were; the new record kind (`capture`) and settings flow through the existing lists automatically.

## M1: Design system (`css/os.css`, `docs/DESIGN_SYSTEM.md`)

- Tokens for spacing (`--sp-1`…`--sp-8`), elevation (`--el-1`…`--el-4`), pills, motion durations by job, press feedback and number sizes, on top of the existing colour and type identity in `theme.css`.
- Shared pieces: segmented control, rings, meters and columns, the liquid reservoir, animated checks, skeletons, switches, chips and the widget card. All in tokens, so the light theme follows.
- Original look: dark glass surfaces with one accent per department, Geist for reading and Instrument Serif only for titles. Nothing is copied from the reference recording's layout, branding or colours; only its interaction principles (responsive feedback, living numbers, rearrangeable widgets) informed the work.

## M2: Animation engine (`js/motion.js`)

- Each redraw compares numbers, meters, columns, rings and liquid levels with the previous draw and animates only what changed, from where it was. Entrances play once per page visit.
- A value that went up makes its card glow once; the thing you just ticked pops; genuine milestones get one ring of light (`celebrate`).
- Any element opts in with `data-count`, `data-fill` (`up`/`down` for columns), `.oring .arc`/`data-ring` or `data-level`.
- Intensity per device: Full, Subtle, Off (`setMotion`, `<html data-motion>`), set in Personalize. The device's reduce-motion setting always wins. No loops, no flashing, nothing slower than 900ms (the water level).

## M3: Command center (`js/hq/overview.js`, `js/hq/widgets.js`)

- The Overview is a grid of widgets that act on real records: briefing, capture, agenda, priorities, attention, hydration (reservoir with quick adds), steps, sleep, nutrition, training, habits (tick in place), goals, focus timer, spending, bills, inbox, insights, travel, reflection (saves a journal line), business metrics, Life Map, departments, accomplished, progress, quick actions.
- Customize: add, remove, resize (S, M, L, XL), drag or use arrows to reorder, reset. Desktop and phone layouts are saved separately in HQ settings (`overview.layouts`); a department you switch off leaves the overview.
- Each widget says where its numbers come from and shows "not recorded" rather than a zero.

## M4: Health

- Hydration: a liquid reservoir (rising level, the number, progress to the target, other drinks as a second layer) on the Hydration page, on Today and in the widget; quick adds save the same water entries as before, in your unit.
- Training: the lift log names a new personal record only when it beats an earlier session of the same lift (the first session never counts), with a toast and one ring (`newRecords` in `js/liftstats.js`).
- Sleep, steps, nutrition and training widgets show the last nights or days with targets, labelled by source (Apple Health for steps and workouts; sleep and food are your own entries).
- Health code is stable and was not rewritten: its pages, routes, `/api/ingest`, the 3 AM day and the backup formats are unchanged. Nothing encourages restriction, compensation or unsafe hydration.

## M5: Life Map (`js/hq/lifemap.js`, `js/hq/lifemapview.js`, `#/lifemap`)

- You in the middle, your life areas around you, and your real goals, subgoals, milestones and habits as you open them. Dashed lines for related goals, arrows for dependencies.
- Pan, wheel or pinch zoom, fit, search, horizon filter (week to year), focus mode; branches grow without moving the rest.
- The details panel edits the records: progress and how it's calculated, milestones (add, complete), subgoals, links. Relationships are stored on goals (`parent`, `related`, `dependsOn`).
- Phones open a hierarchical list by default, which is also the accessible way in.

## M6: Goal system (`js/hq/goals.js`, `js/hq/goalsview.js`, `js/hq/planview.js`)

- Horizons from week to year, subgoals, related goals, milestones, dependencies, numeric and qualitative goals, manual or derived progress with a sentence explaining the calculation (`explainProgress`).
- Coming-up milestones; a ring of light only when a milestone or goal is actually completed.
- Year plan (`#/plan`): optional theme, three words, why, up to six focus areas with an objective each, a closing review, and "turn into a goal". Nothing is filled in for you.

## M7: Calendar (`js/hq/nlparse.js`, `js/hq/calendar.js`)

- Plain-words entry with a live reading: "Gym tomorrow at 2 PM", "Dinner Friday at 7 PM", "Call every Sunday at 11 AM", "Focus time Wednesday from 10 AM to noon", plus dates, ranges, lengths and repeats. Deterministic, no AI. Anything unsure (AM or PM, no day, "tonight") is said, and the form opens to confirm.
- Keyboard alternative to dragging: Alt+arrows move a focused event by 15 minutes or a day; Alt+Shift changes its length; repeating events still ask "this one or all".
- The now line uses the real date; read-only and connected calendars keep their existing rules.

## M8: Quick capture (`js/hq/captureview.js`, `#/capture`)

- Type anything in the Overview hero, Quick add or the capture widget; see where it would go and why, then keep it in Captures or file it now as an event, task, shopping item, note, idea, goal, journal entry, travel idea or admin task. Prefixes (`e`, `t`, `s`, `j`, `trip`…) force a type.
- New record kind `capture`, in the journal privacy group (left out of off-site copies unless allowed).
- Nothing external happens without you: filing creates a local record or opens a form.

## M9: Briefings (`js/hq/briefing.js`, `js/hq/briefingview.js`, `#/briefing`)

- Morning: schedule, possible conflicts, coming up, suggested priorities, reminders, email, health, bills and renewals. Evening: done today, still open, training and activity, ready for tomorrow. The week: time, habits, goals, health trends, spending, next week.
- Sections that aren't connected say "Not available", never zero; each observation carries its basis ("Apple Health", "3 and 3 days with a count", "2 earlier weeks with transactions").
- Week-to-week comparisons need three days with data on each side; spending needs two earlier weeks. Patterns are never called causes.
- A briefing widget shows the one for the time of day; Personalize sets when evening starts and which departments are included.

## M10: Cash flow (`js/hq/cashflowview.js`, `#/cashflow`)

- Income rises above the line, spending falls below it, net is a tick. 6, 12 or 24 months; filter by account; hover or focus for exact figures.
- Pick a month to see its categories against your usual month (the average of other complete months, shown as a mark on each bar), and open a category's transactions.
- Recurring charges with their next expected date and price increases, labelled as estimated.
- Months with nothing recorded are gaps, the current month is marked partial, transfers and card payments are left out and counted, other currencies without a rate are excluded and said so. Nothing moves money.

## M11: Inbox (`js/hq/inboxview.js`, `server/mailstore.mjs`)

Already there from Sprint 03/04: account switching, needs a reply, waiting on them, important, categories, compact previews, deadlines, why each conversation was sorted, rules learned from corrections, send and draft safeguards. Added:

- A Personal / Business switch over any box or category, carried across mailboxes (a read-only filter on Ash HQ's own categories).
- Compact list (one line per conversation, keeping needs-reply, waiting and due tags), saved in settings.
- When each account was last checked, and any that couldn't be, with a link to Connections.
- `?` opens a shortcut sheet.

## M12: Personalize (`js/hq/personalizeview.js`, `#/personalize`)

One page for how Ash HQ looks, moves and reads: theme and motion (per device, with a live preview), the day's end and week start, a 12- or 24-hour clock (followed by every `timeText`, briefings and calendar labels), working days and hours, desktop and phone layouts, departments, default calendar views and hours, the evening-review hour and briefing departments. Units, currency and notifications link to where they live. Existing settings are reused, not duplicated.

## M13: Mobile

- Every page passes at 360, 390 and 430 wide in both themes (added to the smoke test).
- Touch screens get bigger targets without changing the look: invisible hit areas around round checks and small buttons, taller segmented controls and chips, 16px inputs.
- One-handed use: bottom tab bar with Quick add in the middle, sheets for dialogs, phone-specific command center layout, list view for the Life Map, agenda as the default calendar view on phones.

## M14: QA

- Unit and integration tests: 499 passing. New in this sprint: `test/s5experience.test.js` (personal records, layouts, the reservoir, Life Map, plain-words parsing, capture, briefings, monthly cash flow, personalization settings, the clock) and the inbox side filter in `test/hqconnect.test.js`.
- `npm run smoke`, `npm run smoke -- --connected` (synthetic mailbox, calendar and bank through the real connectors) and `npm run smoke -- --large` (5,000 transactions, 1,500 events, 3,000 time entries) pass at six widths. With the large dataset the median page draws in about 45ms and the slowest in about 110ms.
- Browser interaction scripts (Playwright, scratch data only): command center (14 checks: water saved, level, habit tick, resize, remove, add, drag, persistence, phone layout, reset), Life Map, capture and plain-words scheduling (11), briefings and cash flow (26), inbox (14), Personalize (26). All pass.
- Persistence after reload was checked for layouts, the compact inbox and Personalize settings.
- No test was run against a real Google, SimpleFIN or Anthropic account.

## M15: Extras

- Departments left out of briefings, or switched off, are now really left out (the setting was only described before).
- The working-hours hint follows the clock setting.
- HQ settings saved by an older version fill missing keys from the defaults, so tomorrow's activation can't trip over a newer page.
- A long-standing import cycle exposed by the capture wiring was removed.
- Class names that collided with older Health styles were renamed (cash flow, the goals widget, the reflection widget), and the Life Map's labels no longer overlap when several goals sit on one branch.

## Not done, or limited

- **External services:** nothing was verified against real Google, Gmail, Calendar, SimpleFIN or Anthropic accounts. That waits for the owner's activation (`OWNER_SETUP.md`).
- **Calendar drag on phones:** desktop has pointer drag and keyboard moves; phones use the plain-words bar and the event form.
- **Capture with AI:** classification is deterministic only. Sending captures to an AI service would need your permission and isn't wired.
- **Health pages:** kept stable. The sleep, training and nutrition pages keep their existing charts; the new visuals are the reservoir, the record indication and the command-center widgets. Sleep is entered by hand: by design, Apple Health's sleep data is dropped on arrival, so the sleep widget is labelled as your own entry.
- **Portfolio and allocation charts** are unchanged from Sprint 04.
- **One phone control:** the recipe batch picker keeps its small font (raising it made the text collide with its arrow), so an iPhone may zoom when it's tapped.
- **Recordings** in the review archive are short silent screen captures made with sample data in a headless browser.

## Deployment

The Railway service, Postgres storage, backups, the auth cookie, `/api/ingest`, encryption, the connectors and `OWNER_SETUP.md`'s activation steps are unchanged. New settings have defaults, so existing stored settings keep working; the only new record kind is stored like every other item and is already in backups, export and import through `KIND_IDS`.
