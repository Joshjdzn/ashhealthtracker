# Interaction design system (Sprint 07, milestones 39–46; Sprint 08)

How Ash HQ asks for things. The aim: the few things most entries need come first, as controls that are quick to use by touch, mouse or keyboard; exact entry is always there; everything else opens when wanted; and a live preview shows the result before it's saved. Visual tokens (colour, type, space, motion) are in `DESIGN_SYSTEM.md`; this document is about entering and changing records.

## Rules every control keeps
1. **Exact entry is always available.** A slider has a number box beside it; a time preset has a time box; a duration preset has a minutes box; a split editor has amount boxes; a date strip has a date box. Nothing precise is replaced by something decorative.
2. **Real form controls underneath** (radio, checkbox, number, date, time), so keyboard, screen readers, autofill and the shared `readRecordForm` work unchanged. Records saved through the new editors are the same records, through the same save path.
3. **Colour is never the only cue.** Categories have an icon and a name; statuses have words; warnings have an icon and text.
4. **Touch targets of at least 40px; inputs at 16px on phones** (no zoom on focus); sheets respect safe areas.
5. **Progressive disclosure:** sections such as place, repeat, reminders, availability, guests, notes, privacy and linked records are collapsed (`more()`), and show a short summary of what's set.
6. **Live preview and consequences:** the preview shows the record as it will appear, plus what follows (overlaps, working hours, a trip that day, what a split adds up to, a loan's payoff, a subscription's yearly cost).
7. **Motion is small, purposeful and interruptible**, through the tokens, and stops with reduced motion.
8. **Nothing external without confirmation:** Google changes are previewed before anyone is emailed; share links need confirmation; nothing pays, books or cancels.

## The kit (`js/hq/ix.js`, class prefix `kx-`)
| Control | Use |
|---|---|
| `stepper` | − [exact number] +, hold to repeat |
| `slider` | get close fast, with the exact box and marks |
| `segmented` | a few exclusive options (radios) |
| `tiles` | category or type selection with icon and colour (radios or checkboxes) |
| `chips` | several of a list, or one |
| `people` | avatars to tick, stored as People ids ("Me" first) |
| `toggle` | on/off with role="switch" and a hint |
| `rating`, `priority` | stars (0 = not rated); low/normal/high with words |
| `timePick`, `durationPick` | presets plus the exact box |
| `dateRange` | a month calendar plus two date boxes; nights and days counted |
| `splitEditor` | equal, exact, percent or shares; adds up to the cent, says why not |
| `preview(name)` / `previews[name]` | a live preview redrawn on every change |
| `more(title, body)` | a collapsible section with a summary |

Behaviour is wired once by delegation on the document, so a control works in a page, a panel or a sheet without mounting. The page-level `data-act-input`/`data-act-change` hooks and focus keeping in `app.js` let a page react as you type without losing the caret.

## The calendar's event editor (`js/hq/evedit.js`)
Order: **title → category → date → start → duration**, then the rest.
- Category tiles with each category's colour and icon; "Use again" chips for recent event types (title, category, duration, place).
- A 14-day date strip plus the exact date; All day reveals an end date.
- Start presets and an exact time; duration presets, exact minutes and an exact end time. The end is worked out and kept in step.
- A strip of the day: working hours shaded, other events as hatched blocks, the event as a block you can drag, stretch from its edge, tap to move, or move with arrow keys (Shift changes its length), in 15-minute steps.
- Live preview: how it will look, then overlaps, outside working hours (for work categories), during a trip, the day's planned time, and free times that fit (tap to use one).
- Repeat builder: Once, Daily, Weekdays, Weekly (with day chips), Monthly, Yearly, Every few days; every N; an optional end date; a sentence saying what it means.
- Expandable: place and time zone, repeat, reminder, availability (status, show as free), calendar and guests (Google), notes, privacy, linked records.
- Opening an existing event shows a **read-only card** first (when, where, repeats, reminder, overlaps, trip, privacy, source) with Edit, Duplicate, Delete and a quick category change. Repeating events keep the "this one or the series" choice; Google events keep their own panel; events that aren't yours to edit get a local "show events named like this as…" rule instead of an edit.

## Calendar presentation (`js/hq/calstyle.js`, `calendar.js`)
Category colours and icons (yours first), colour by category or by Google calendar (display only), Everything/Personal/Work, layers (tasks, home tasks, renewals, bills, trips, bookings, money dates, dates, milestones, time blocks), density (compact, comfortable, spacious), working-hours shading, a foldable all-day row with grouped tasks and "+N more", Day/3 days/Week/Month/Agenda, a Now button and label, a day summary, week allocation by category, free time in the agenda, and a week strip on phones.

## Forms transformed in Sprint 07
| Record or action | Editor |
|---|---|
| Event (create and edit) | `evedit` (with the read-only `evcard`) |
| Trip | `tripedit`: date range calendar, destinations, travellers, status, purpose tiles, budgets, currency, starting kits |
| Reservation | `resedit`: type tiles first, legs, status and payment, cost and split, live preview, duplicate warning |
| Itinerary item | `planedit`; moving between days by drag or a Move menu; `itcal` calendar preview |
| Trip expense | `expedit`: big amount, category tiles, split editor |
| Payment between people | `peeredit`: direction, person, amount, platform chips, bank match |
| Place, highlight, preparation item, packing paste | `placeedit`, `hledit`, `ppedit`, `pkpaste` |
| Travel Mode, sharing | `tmode`, `tshare` (parts as toggles, who it's for, formats) |
| Subscription or bill | `billedit`: kind, amount, frequency, due, account, category chips, status and trial, scope, autopay, cancellation and price history, preview with monthly/yearly/next three |
| Expected income | `expinc` |
| Loan, loan payment, calculator | `loanedit` (rate slider with exact box, rate changes kept as history), `loanpay` (type, amount, optional split, correction needs a note), the calculator page (sliders with exact boxes) |
| Venmo import | `venmoprev`: preview, duplicates skipped |
| Delete with dependants | `delplan`: what goes with it, what just loses the link, money never pre-ticked |
| Reconcile links | a Link button per suggestion, with Undo |

The generic "new" and "edit" actions route trips, reservations, bills, loans, expenses, payments and places to these editors from anywhere in the app (`js/hq/editors.js`).

## The generic record form, rebuilt on the kit (Sprint 08)
The remaining kinds keep one shared form (`recordForm` in `kit.js`, layouts from `forms.js`), but it is now built from kit controls, and a per-kind layer (`ENHANCE`, `DYN` in `forms.js`) shapes each one:

| Key | Effect |
|---|---|
| `adv` | Fields under **More details**, so a new record asks only what matters |
| `quick` | Date chips: `future` (Today, Tomorrow, Next week) or `past` (Today, Yesterday) beside the date input |
| `icons`, `tiles`, `subs`, `relabel` | A fixed list as picture tiles, with short labels and a line under each |
| `seg` | A short list as a segmented control ("—" reads "None") |
| `stepper`, `presets` | − and + or one-tap presets, always with the exact-value box |
| `when` | Show a field only for certain answers (`"f.kind=quantity,duration"`); `ix.js` `paintWhen` |
| `remember` | Start with your last choice on this device (`ash-last:<kind>:<field>`). Amounts never: `NEVER_REMEMBER` refuses them |
| `fill` | Choosing a known value fills what usually goes with it (a merchant's category and account); `ix.js` `autofill` |
| `order` | Field order when the schema's order isn't the natural one (a transaction starts with the amount) |

Reference fields (`ref`) and fixed-list text fields are choices, never free text. Live previews are `previews["rec-<kind>"]` in `recprev.js`. `docs/EDITOR_AUDIT.md` lists every editor and what's left. Rewards balances (`loyedit`) and rules (the Rules editor) moved to purpose-built editors in Sprint 08.

## Motion in editors (Sprint 08)
Dialogs and sheets animate out (the native `close` is wrapped, and `open` reads false while leaving). On phones a sheet follows a finger down and closes past a threshold, springing back otherwise. Suggestion chips apply on pointer-down so a blur repaint can't swallow the tap; a click covers keyboards. All of it stops with reduced motion or Personalize → Motion → Off.

## Accessibility checks done
- Keyboard: every control is a native input or a button; the time strip block is a focusable slider with a text value; arrow keys move it; calendar events move with Alt + arrows (Shift to resize).
- Screen readers: tiles and chips are radios or checkboxes with labels; previews are `aria-live="polite"`; icons are `aria-hidden`; status words ("tentative", "repeats", "private") are in the text.
- Reduced motion: transitions and drag easing stop (`prefers-reduced-motion`).
- Phones: checked at 390 wide (editor, card, calendar views, Wealth and Travel pages): no horizontal overflow, 16px inputs.
- Not done: a full screen-reader walkthrough with VoiceOver or NVDA, and automated contrast measurement of every category colour on both themes.
