# Sprint 08 report: experience, intelligence and automation

## Summary
Sprint 08 aimed to make Ash HQ feel easier, more intelligent and more enjoyable, without changing what it stores or how it's protected.

- **Motion:**
  - pages cross-fade;
  - dialogs and sheets animate out, and on phones you can swipe a sheet down to close it;
  - lists glide when rows move;
  - saves confirm with a drawn check;
  - charts draw in;
  - pages load behind skeletons instead of a blank screen;
  - all of it follows Personalize → Motion and reduced-motion settings.
- **Editors:** every generic form became a guided editor:
  - short by default, with More details;
  - date chips, tiles, segmented choices and steppers, always next to an exact-entry box;
  - fields that appear only when they apply;
  - live previews;
  - it remembers your usual account or category (never an amount);
  - a merchant fills its usual category.
  - Rewards balances and rules got proper editors. See `EDITOR_AUDIT.md`.
- **Autopilot**, a new automation engine:
  - proposes what's worth doing across Wealth, Travel and Time, each with its reason;
  - makes small organising changes (categories, links, duplicate marks) when you approve them or trust that detector;
  - logs every change with Undo;
  - never sends, pays, buys, cancels, books or invites. See `AUTOMATION.md`.
- **Overview** opens with a daily command centre: Today (timeline and priorities), Needs you (the top of the Action Center), and Coming up (the next seven days). Each section can be switched off, and the widget grid follows as "At a glance".
- **Calendar:**
  - hours fit the day, with the full day one tap away;
  - a Plan tray for dragging or tapping tasks into time;
  - event templates;
  - a category suggested from an event's words, with the reason;
  - "usually at" times;
  - Google's event colours (read only);
  - Specular commitments marked and filterable, without copying anything to or from Specular HQ;
  - swipe between days and tap to place on phones.
- **Sprint 07 gaps:**
  - savings milestones on the bar, with a calculated pace;
  - a Planning what-if ("what would an extra amount a month do?");
  - Travel and Wealth in the Action Center;
  - cross-department checks (what lands while you're away, spending during a trip, trip prep);
  - the remaining generic editors.

Everything was built and checked on invented data. No real account was connected, no production data was read or changed, and no destructive operation was run anywhere but scratch stores.

## Verification
- `npm test`: **664 passed, 0 failed** (Sprint 08 added 42 tests in 6 files).
- `ASH_TEST_SEAL_RECORDS=1 npm test`: **657 passed, 7 skipped** (the 7 check plaintext storage and don't apply when everything is sealed).
- `npm run smoke`: every page at 1440, 1280, 390, 360 and 430 wide, dark and light: **all pages passed** after every checkpoint.
- Browser checks (Playwright, Chromium, sample/explore data) at 1440 and 390 for each feature; see `TEST_REPORT.md`.
- Security regression: `SECURITY_REGRESSION_REPORT.md` (a self-review with tests, not an independent audit).
- Migration and restore: `test/s8migration.test.js`, run against a real server on scratch stores.
- Each verified checkpoint was committed and pushed to `claude/trusting-bardeen-kysq1o`, which Railway deploys.

## Milestone status
Legend: **Done**; **Partial** (what's missing is stated); **Not started**.

| # | Brief section | Status | What was delivered / what's missing |
|---|---|---|---|
| 1 | Website-wide interaction overhaul | Done, with stated exceptions | All 23 generic editors are guided kit forms, with previews for 11 kinds. Reference fields are choices now (some were free text). New rewards editor; rules open the Rules editor. Settings gained an Ash HQ index row and readable privacy-group names. **Not redesigned:** Health editors (kept stable by design), the Sprint 07 Travel/Wealth editors (motion only), Plan and Checklist (plain forms). |
| 2 | Premium visual and motion system | Done | `js/motion.js`: page cross-fades (View Transitions, only between pages), dialog exits, swipe-to-dismiss sheets, FLIP list movement (animated filtering and sorting), success check, chart draw-in, skeletons, Plan-tray drag feedback. Reduced motion and Personalize's Full/Subtle/Off are respected. The Overview command centre replaces the old sparse top of the page. **Not done:** a whitespace pass over every department dashboard; some cards (e.g. savings goals in a row with a taller neighbour) still stretch. |
| 3 | Calendar | Done | Fitted hours with Full day; Google colours; templates (save from an event card, use from the editor); category suggestions with a reason; Plan tray (drag or tap-then-tap); usual times; Specular marks and view; phone swipe and tap-to-place. Google sync, repeats and guest confirmations unchanged. |
| 4 | Automation engine | Done | 11 detectors (`AUTOMATION.md`). Trusted runner, review sheet, history with Undo, duplicates sheet, Action Center items. The hard limits are enforced in the engine and tested. |
| 5 | Overview as a daily command centre | Done | Today, Needs you and Coming up, each switchable in Customize. Health, habits, money and trips continue in the widget grid below, without duplicates (widgets the command centre covers are left out). |
| 6 | Reduce manual entry | Done | Remembered choices (never amounts), merchant autofill, date chips and presets, category suggestions, usual times, templates, Autopilot categorising from your own history, calculated goal pace. Nothing important is guessed: suggestions say why, and amounts are always typed. **Not done:** "save and add another" in editors. |
| 7 | Sprint 07 gaps | Done, except one item | Travel and Wealth in the Action Center (via Autopilot); cross-department checks (`away`, `tripexp`, `prep`, `bookings`); savings milestones; Planning what-if; calendar templates; categorisation (`categorize`) and duplicates with Reconcile from Sprint 07; remaining generic editors. **Not changed:** optional-integration preparation. The Sprint 04 guided connection setup still covers it, and no credentials were requested. |
| 8 | Mobile | Done | Sheets swipe down; 16px inputs; editors passed a touch-target check (no targets under 32px, hit areas about 40px). Fixed: editor sheets were 358px wide on a 390px phone (now full width); the calendar arrows were squeezed to 16px beside a long title, and Full day and Plan were cut off the right edge (the header now wraps on phones). Command-centre links got taller hit areas on touch screens. Calendar swipe between days and tap-to-place. **Not tested:** a real phone (emulated viewports only). |
| 9 | Data preservation and security | Done | No production data touched. Backward-compatible settings (Sprint 07 settings load with defaults and keep every choice). Restore and export/import tests cover the new data. Sealed-suite run. New kind `autolog` is in backups and the finance privacy group. Autopilot ids must be well formed (found and fixed during the review). |
| 10 | Autonomy | Done | No routine confirmations were asked for. |
| 11 | Review archive | Done | `ASH_HQ_SPRINT_08_REVIEW.zip`: sanitized source (tested independently after extraction), reports, before/after screenshots, desktop/mobile/interaction screenshots, recordings. |

## Notable fixes during the sprint
- Reference fields (an account, a goal, a trip) and fixed-list fields rendered as free-text boxes in generic forms, so a typo broke the link. They're choices now.
- Rewards balances opened a form with only a title; `hq-new autorule` did the same. Both now open proper editors.
- Transactions marked as duplicates still counted in spending and cash flow; `dupOf` is honoured everywhere totals are made.
- The Settings privacy lists showed two groups by their internal names ("calendars", "documents").
- A stray inline event handler on the Planning what-if was blocked by the page's content policy. It's now a registered no-op form.
- Savings pace counted contributions dated in the future. Only past ones count now.
- Autopilot accepted a malformed record id in an op; ids must now be well formed.
- On phones the guided editors (and the event editor, since Sprint 07) opened 358px wide and pinned to the left on a 390px screen: their desktop width rules out-ranked the phone sheet rule. They're full-width sheets again, and `s8layout` fails if a new width rule forgets its phone override.
- On phones the calendar's arrows shrank to 16px beside a long title, and the Full day and Plan buttons were cut off past the right edge (so the Plan tray couldn't be opened on a phone). The header now wraps onto a second row; checked from 360 to 1280 wide.

## Owner actions
None are needed for Sprint 08 to work. Optional:
- Trust the detectors you want to run on their own (`#/autopilot`). Start with categorising; every change can be undone.
- Tell the calendar what counts as Specular: Calendar → View options → Specular commitments (words in a title, categories or calendar names).
- Choose which command-centre sections to keep: Overview → Customize.
- From Sprint 06, if not done yet: two-step sign-in, recovery codes, a passkey, record encryption (see `OWNER_SETUP.md`).

## Honest list: unfinished or unverified
- **Not redesigned:** Health editors (by design), the Sprint 07 Travel/Wealth editors (motion only), Plan and Checklist forms. Settings is still one long page (with an index).
- **Not built:** "save and add another", a whitespace pass over every department dashboard, optional-integration preparation beyond Sprint 04's guides.
- **Not verified:** Safari and Firefox (Chromium only); a real phone; a screen-reader walkthrough of the new editors and the Plan tray drag (the tray has a tap-then-tap alternative for keyboards and touch).
- **By nature:** very short calendar events (15 minutes) are small tap targets on phones. Tapping opens the event card.
- Autopilot's trusted runner has been checked against a throwaway server with invented data, never against the owner's real records.
- View Transitions are a progressive enhancement: browsers without them switch pages instantly.

## Where to look
| Area | Files |
|---|---|
| Motion | `js/motion.js`, `css/os.css` (Sprint 08 motion section), `toast()` in `js/app.js` |
| Editors | `js/hq/kit.js` (`recordForm`), `js/hq/forms.js` (`ENHANCE`, `DYN`, `NEVER_REMEMBER`), `js/hq/recprev.js`, `js/hq/ix.js`, `js/hq/editors.js` |
| Autopilot | `js/hq/autopilot.js`, `js/hq/autopilotview.js`, `docs/AUTOMATION.md` |
| Command centre | `js/hq/command.js`, `js/hq/overview.js` |
| Calendar | `js/hq/calstyle.js`, `js/hq/calplus.js`, `js/hq/calendar.js`, `js/hq/evedit.js`, `js/hq/gcalmap.js` |
| Wealth | `js/hq/wealth2.js` (`milestoneTrack`), `js/hq/wealthplus.js` (milestone bar, what-if) |
| Tests | `test/s8autopilot`, `s8calendar`, `s8wealth`, `s8security`, `s8migration`, `s8layout` |
