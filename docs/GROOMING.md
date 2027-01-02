# Skincare & grooming (version 2)

The Grooming page (`#/grooming`, Appearance → Routine) tracks the owner's personal-care routine: a daily checklist, scheduled grooming and maintenance, overnight care, treatment cycles, products, appearance photos and check-in notes. This page describes version 2, the update the owner asked for in their Skincare & Grooming brief. Version 2 keeps every past tick, streak, photo, note and product.

## Where things live

| What | Where |
|---|---|
| The rules: sections, schedules, scoring, product fields, the upgrade | `js/grooming.js` (pure; tested in `test/grooming.test.js` and `test/grooming2.test.js`) |
| The page | `js/groomview.js`; acts and forms in `js/app.js` (search for `groom-`); styles in `css/app.css` (Health's) and `css/os.css` (version 2 additions) |
| The routine | meta `grooming` (`PUT /api/grooming`), `{ v, start, items }`. It stays `null` until the owner changes something, and `DEFAULT_ROUTINE` stands in until then |
| A day's checklist | `manual.groom` on the day: `{ [stepId]: entry }`, merged one step at a time by `PATCH /api/days/:key` |
| Products | items of kind `product` (`state.library.products`) |
| The one-time upgrade | `server/groomupgrade.mjs`, run by the migration step `grooming-v2` (`server/migrations.mjs`), after an import and after a restore |

### Day entries

| Entry | Meaning |
|---|---|
| `true` | Done. |
| `{ times: ["13:10"] }` | An as-needed step logged at those times (sunscreen reapplication). |
| `{ used: ["p_clay"] }` | The styling picker: the products used that day. |
| `{ start: "22:40", end?: "07:05" }` | Overnight care, put in at bedtime and taken out the next morning. Both times are stored on the night it started. |
| `{ skip, missed: true }` | Skipped on purpose. It counts as not done. |
| `{ skip, na: true }` | Didn't apply. It's left out of the score. |
| `{ skip }` | A skip saved before version 2. It's left out, as it always was, so old history scores the same. |

## Sections and scoring

Each section belongs to a group, and each group is scored on its own.

- **Daily care**: morning before showering, during the shower, after showering, and evening before bed. This is the headline score, the streak, the calendar, the rail's "left" count and what Goals read (`js/hq/bridge.js`).
- **Overnight care**: the retainer and its cleaning. A night belongs to the day you went to bed (the day still ends at 3 AM). Putting the retainer in at bedtime counts for that night. The next morning a "Last night" block offers "Took it out", which is saved to that night. So a morning tap never lowers the new day's score, and the night never lowers daily care.
- **Scheduled grooming & maintenance**: trims, nails, eyebrows, the nose and ear check, tool cleaning, and the razor-blade check. It has its own card. A task counts once on the day it falls due and once when you do it, not every day it waits. Optional cosmetic grooming (the chest and stomach trim) never counts.

What never lowers a score: optional steps, paused or switched-off steps, steps waiting to start (retinol's consistency prerequisite), not-yet-due steps, steps that didn't apply, conditional steps on days they don't apply, the styling picker, and inactive or backup products. Missing is never zero: a day with nothing logged is left out of percentages.

An item's `was: [{ to, section }]` remembers the sections it used to be in. Moving a step, as the upgrade does with eyebrows, never rescores past days.

## Step options (in `js/grooming.js`)

| Field | Meaning |
|---|---|
| `sched` | A list of `{ from, type, … }`, where each edit applies from its day. Types are `daily`, `days`, `every` (min–max days; `day` moves the due date to the nearest chosen weekday, which is how weekly grooming lands on Sundays), `cycle` (treatments) and `asNeeded`. |
| `when: [ids]` | A conditional step, due only on days one of those steps is done. Examples: aftershave on shaving days, cleaning the groomer after a trim. |
| `pick: true` | The products become choices you tick each day. It's never scored. |
| `span: true` | Started at bedtime and finished the next morning. |
| `avoidAfter: id` | A caution tag, used on the washcloth: not on freshly shaved skin. |
| `unlock`, `startOn`, `basic`, `off`, `removed`, `cycles`, `lastDone`, `added` | As in version 1. |

## Products

A product has these fields: name, brand, category, **purpose**, **directions**, **status** (active, optional, paused or backup; archived means used up), purchase date and price, how often it's used (from the routine unless typed), replacement tracking, **running low**, and notes. "Last used" is worked out from the checklists (`lastUsed`) and never stored. A product can sit in the inventory without being on the checklist. Paused and backup products are never offered in the styling picker. Renaming a product can also rename the steps that carry its name.

The categories are facial skincare, dental, orthodontic, hair care, hair styling, facial shaving, body grooming, body care, deodorant & fragrance, and lip care. Aussie stays the only scheduled shampoo and conditioner. The BASED conditioner is a backup that no step uses, and the Skin Revival Spray is paused pending an ingredient review.

## The upgrade (once, nothing deleted)

`upgradeRoutine(saved, today, productMap)` and `upgradeProducts(products)` are pure and tested. `upgradeGrooming(store)` applies them:

- **New steps** join from the owner's day the upgrade runs (`added`), so past days are unchanged.
- **Eyebrows** move from after-shower to maintenance, with `was` recording the move. The new Sunday schedule applies from that day.
- **The owner's edits win.** A name, detail, product list or schedule changes only where the saved value was still the version-1 default. Pauses stay as they are. If the owner had reordered a section, their order is kept and new steps are slotted in.
- **No duplicates.** A step or product the owner had already added (a retainer step, say) is reused rather than copied.
- **Removed steps.** A step the owner removed that version 2 lists comes back from that day as a fresh step, and its history stays with the old one.
- **Products.** New products are added (marked as starting ones). Blanks are filled without overwriting the owner's words. A deleted product stays deleted. The old catch-all "Hair styling products" is archived if it was never edited.
- **Sites that never saved a routine** get the first version, started on their first logged day, and then the upgrade. Their history therefore keeps the rules it was scored under.
- **Markers:** the routine's `v` (2), and meta `productsSeeded` = 2. Both travel with backups, so restoring an older backup upgrades that data again.
- `DATA_FORMAT` is 13. The deployment gate rehearses the upgrade on an isolated copy and keeps a pre-migration backup (`docs/DEPLOYMENT.md`).
- **Old tabs.** `PUT /api/grooming` refuses (409, "Reload the page…") a routine older than the one stored. A tab loaded before the update therefore can't save over the new steps.

## Checks

- `npm test` includes `test/grooming2.test.js` (the model and the upgrade, including "every past day scores exactly as before") and `test/groomupgrade.test.js` (start-up migration, the gate rehearsal, the version guard, import).
- `node scripts/layout-audit.mjs --routes grooming` checks the page at 1440, 1024 and 390.
