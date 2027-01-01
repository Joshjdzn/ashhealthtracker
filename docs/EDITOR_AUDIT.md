# Editor audit (Sprint 08)

Every way of creating or changing a record in Ash HQ, what it looked like before Sprint 08, what it is now, and what's left. "Before" screenshots of 28 editors at desktop and phone width were taken at the start of the sprint (the archive's `screenshots/before/`). The same editors after the sprint are in `screenshots/after/`.

## How editors work now

There are two kinds of editor:

1. **Purpose-built editors**, for records with more structure than a list of fields (events, trips, reservations, bills, loans and others). Each has its own panel. `js/hq/editors.js` sends the generic "new" and "edit" actions (`hq-new`, `hq-edit`) to them, so every button that adds or edits one of these records opens the same editor.
2. **The generic record form** (`recordForm` in `js/hq/kit.js`), which builds a form from a record's schema in `records.js`. Sprint 08 rebuilt it on the interaction kit (`ix.js`). A per-kind layer at the end of `forms.js` (`ENHANCE`, plus `DYN` for choices drawn from your records) decides how each kind's form behaves:
   - `adv`: fields that live under **More details**, so the form is short by default;
   - `quick`: date chips (Today, Tomorrow, Next week for future dates; Today, Yesterday for past ones);
   - `icons`/`tiles`/`subs`/`relabel`: a fixed list shown as picture tiles with short labels and a line underneath;
   - `seg`: a short list as a segmented control;
   - `stepper`/`presets`: numbers with − and + buttons or one-tap presets, and a box for the exact value;
   - `when`: show a field only for the answers it applies to;
   - `remember`: fill a field with what you chose last time for that kind (kept in this browser; never amounts);
   - `fill`: choosing a known value fills the fields that usually go with it (a merchant fills its usual category and account).
   Live previews for the generic form are in `js/hq/recprev.js` (`previews["rec-<kind>"]`).

Rules every editor follows:
- **Exact entry stays available.** Sliders, steppers, chips and presets always sit next to a real input for the exact number, date or time. Amounts are typed; nothing is a slider only.
- Reference fields (`ref`: an account, a goal, a trip) and fixed-list text fields are choices, not free text. Before Sprint 08 some rendered as plain text boxes, where a typo broke the link.
- Nothing fills in an amount, a balance or a date you didn't give. `remember` never applies to amounts, and autofill only copies from your own earlier records.
- Saving goes through the same path as before (`data-form="record"` → `saveRecord`), so validation (`cleanRecord`), history, links, encryption and Google sync are unchanged.
- Phones: editors open as bottom sheets you can swipe down to close. Inputs are 16px so the phone doesn't zoom, and touch targets are at least 44px.

## Inventory

Legend: **Built** = a purpose-built editor. **Kit form** = the generic form with a per-kind layer. **Plain form** = the generic form without a per-kind layer. "Preview" means a live summary updates as you type.

### Time
| Record | Editor | Sprint 08 change | Preview | Notes |
|---|---|---|---|---|
| Task | Kit form | Priority segmented; due-date chips; type, schedule, repeat, subtasks, goal, notes, private under More details | Yes: when it's due, how it sits against today | |
| Event | Built (`evedit.js`) | Templates row; category suggestion with its reason ("the word 'sync'"); "usually at" time chip; Save as template from the event card | Yes | Google sync, repeats, single-occurrence edits and guest confirmation unchanged |
| Time entry | Kit form | Past-date chips; note, focus, break under More details | — | Timers create these automatically |
| Leverage opportunity | Kit form | Type tiles; weekly-frequency presets | — | |
| Plan (time block) | Plain form | — | — | Usually made by Planning or by dragging on the calendar, rarely by hand |

### Mind
| Record | Editor | Sprint 08 change | Preview | Notes |
|---|---|---|---|---|
| Journal entry | Built (journal page, autosave) | Motion only | — | Never scored |
| Mindfulness session | Kit form | Minute presets; past-date chips | — | |
| Learning topic | Kit form | Progress stepper (exact value kept) | — | |
| Note | Kit form | Links, tags, review and privacy under More details | — | |
| Decision | Kit form | Confidence stepper; review-date chips; reasoning and outcome fields under More details | — | |

### Lifestyle (home, people, admin)
| Record | Editor | Sprint 08 change | Preview | Notes |
|---|---|---|---|---|
| Home task | Kit form | Due and start chips | Yes | |
| Appliance or item | Kit form | Category tiles; purchase-date chips | — | |
| Household supply | Kit form | Remembers the last category; "every N days" stepper | — | |
| Renewal or obligation | Kit form | Type tiles; due chips; reminder stepper | Yes | |
| Checklist | Plain form | — | — | Items are ticked on the page |
| Person | Kit form | Relation presets; anniversary, gifts, notes under More details | Yes | |
| Experience | Kit form | Kind tiles; date chips | — | |
| Purchase | Kit form | Status tiles; date, return-by and warranty chips | Yes | Refunds and disputes shown on Purchases |
| Document | Built (`docedit`) | Motion only | — | Files are sealed by the vault |

### Travel
| Record | Editor | Sprint 08 change | Preview | Notes |
|---|---|---|---|---|
| Trip | Built (`tripedit`) | Motion only | — | "With" picks from People |
| Reservation | Built (`resedit`) | Motion only | Yes | |
| Place | Built (`placeedit`) | Motion only | — | No invented coordinates |
| Travel template | Built (Travel → Templates) | — | — | |

### Wealth
| Record | Editor | Sprint 08 change | Preview | Notes |
|---|---|---|---|---|
| Account | Kit form | Type tiles; currency, last four, scope under More details | Yes | |
| Transaction | Kit form | Amount first; kind tiles with short labels; past-date chips; remembers the last account; a known merchant fills its usual category and account | Yes: signed amount, where it counts | Autopilot can categorise from your own history, only when trusted |
| Bill or subscription | Built (`billedit`) | Motion only | Yes | Cancelling is always on the service's own page |
| Shared expense | Built (`expedit`) | Motion only | — | Splits in the cost's own currency |
| Peer payment | Built (`peeredit`) | Motion only | — | Nothing is sent to anyone |
| Loan | Built (`loanedit`) | Motion only | Yes | Rate changes kept as history |
| Rewards balance | **Built (new, `loyedit`)** | Was a title-only form. Now: programme, kind tiles, balance today (kept as a dated entry; older ones stay), expiry, linked card, history | Yes | |
| Savings goal | Kit form | Kind tiles; deadline chips; **milestones on the bar** and a calculated pace on the Savings page | Yes | |
| Holding | Kit form | Remembers the last account; as-of chips | Yes | |
| Investment activity | Kit form | Remembers the last account; date chips | — | |
| Business metric | Kit form | Label, source, note under More details | — | Entered or imported; Specular HQ stays separate |

### Goals
| Record | Editor | Sprint 08 change | Preview | Notes |
|---|---|---|---|---|
| Goal | Kit form | Measure tiles with a line each; only the fields for the chosen measure show; target and review chips | Yes | Changing a goal never rewrites history |
| Habit | Kit form | Area tiles; frequency segmented; times stepper; target and unit appear only for "quantity" or "duration" habits | Yes | Optional and paused habits are never "missed" |

### Overview and automation
| Record | Editor | Sprint 08 change | Preview | Notes |
|---|---|---|---|---|
| Rule | Built (Rules editor) | `hq-new autorule` used to open a title-only form; it now opens the Rules editor | — | |
| Capture | Built (Capture page) | — | — | Plain words, no AI |
| Automation history | Not editable | New in Sprint 08: each Autopilot change with what it was before, and Undo | — | |

### Health and Appearance (kept stable)
The Log dialog, food dialog, weight, grooming, hydration, steps and reading editors are Health code. `CLAUDE.md` asks for it to stay stable, so Sprint 08 changed only the shared behaviour: dialogs animate out, sheets can be swiped down on phones, and success toasts show a check. Their inputs, routes and stored formats are unchanged.

### Settings
| Area | Sprint 08 change |
|---|---|
| Settings index | New **Ash HQ** row (departments on, and whether private groups leave the server) that jumps to its section |
| Settings → Ash HQ | Two privacy groups showed their internal names ("calendars", "documents"). They now read "Outside calendars" and "Documents", with a line saying what each covers |
| Settings → Ash HQ → Calendar | Fitted hours, templates and Specular keywords live in `hq.calendar` and are edited from the calendar's View options |
| Autopilot trust | Per-detector switches on `#/autopilot` (`hq.autopilot.trust`); only the three detectors that change categories and links can be trusted |
| Overview sections | Today / Needs you / Coming up switches in Overview → Customize (`hq.overview.command`) |
| Personalize, Privacy & security | Unchanged |

## Verified
- All 23 generic forms open at 1440 and 390 with no console errors (Sprint 08 check script), and each saves through `saveRecord`.
- Task flow: date chips and priority save and survive a reload. Merchant autofill fills category and account, never the amount. Habit `when` fields appear and disappear with the answer. Rewards editor keeps older balances. Rules route to the Rules editor.
- Tests: forms and schemas are covered by the existing record tests; the new logic is in `test/s8*.test.js`.

## Left for later (honest list)
- **Plan** and **Checklist** still use the plain generic form. Both are usually made elsewhere (Planning and the calendar; ticking items on the page).
- **Purpose-built Travel and Wealth editors** (trip, reservation, bill, expense, peer, loan, place) were built in Sprint 07. Sprint 08 gave them the new motion but didn't redesign them.
- **Health editors** were deliberately left as they are (see above).
- There's no "save and add another" button yet. Quick add (`#quickdlg`) and the ⌘K palette stay the fastest way to add several records in a row.
- Settings is still one long page. The index now jumps to each section, but the sections weren't split into separate pages.
