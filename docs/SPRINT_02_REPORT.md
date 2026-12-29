# Ash HQ: Sprint 02 report

Sprint 02, "Automation, intelligence & premium refinement", made Ash HQ more trustworthy, more automatic where that was possible without the owner's credentials, and more finished: stricter data integrity and privacy, honest saving, a Setup Center, live read-only calendars, smarter money imports, an intelligence engine, a light theme, shared interactive charts, an Automation Center and a browser smoke test.

Every Health page, route, data format, the auth cookie, `/api/ingest` and the backup formats are unchanged.

All work is on `claude/trusting-bardeen-kysq1o`, pushed in eight verified milestones (Railway deploys each push).

- **Tests:** `npm test` has **402 passing, 0 failing** (343 at the start of the sprint, 59 new).
- **Browser smoke test:** `npm run smoke` passes all 44 pages in four width/theme passes, with sample data and with a large dataset.

## What shipped

| Milestone | Commit | Summary |
|---|---|---|
| M1 Data integrity, reliability & privacy | `b89120c` | Explicit, session-only sample exploring that's refused at the API layer. Backups and recovery for HQ-only use. Private tasks, events and notes. One privacy filter for every copy that leaves the server. Department exports. Currency, debt and split accuracy. Honest saving with an offline queue. |
| M2 Setup Center | `61327d4` | `#/setup`: 29 steps across departments, 13 optional templates (cleaning, packing, routines…) that add only what's missing, and contextual suggestions on pages that can be dismissed for good. |
| M3 Time | `6454c08` | Read-only calendar subscriptions by secret iCal address (SSRF-guarded, refreshed every 3 h). Recurring events: change or skip one occurrence, move the series, clash markers. Hours range and work week, calendar search. A planning assistant: fits, windows, deadline risk, work–life balance. Calendar-to-time-log confirmation and planned vs recorded. |
| M4 Wealth | `9807842` | Categorisation rules and learning from history, transfer pairing, refund matching, saved column mappings, import history and undo, duplicates, bulk edits, reconciliation lines, recurring-charge detection (price rises), 12-month trends, business accounts kept apart, a 3-way scenario comparison, and connection architecture (not connected). |
| M5–M6 Departments & intelligence | `1395d25` | Journal calendar, tags, templates and Markdown preview. Meditation timer that survives refresh. Topic activity, decision reasoning. Trip tasks, spend and review. Household "who", goal dependencies and timeline. An intelligence engine (patterns, not causes, with thresholds), an Insights page with feedback, a monthly review and a richer daily briefing. |
| M7 Visual | `78f1048` | System/Dark/Light theme (the light version of the Health stylesheet is generated, so dark is untouched), a shared chart with gaps, scrub, compare, ranges, drill-down and screen-reader tables, touch scrubbing on every chart, net worth and weekly-hours charts, drag-to-arrange Overview. |
| M8 Automation Center | `570805f` | `#/automation`: 13 automations and integrations, each with status from real facts, source, last activity, what it can touch, what it needs, errors, and only working actions. |
| M9 QA | `ff207b1` | `scripts/smoke.mjs` browser smoke test (with a large-data mode). Performance measured. Escape closes the palette. Docs, this report and the archive. |

Details of every change, file by file, are in `DEVELOPMENT_PROGRESS.md` ("M1 — what changed" … "M9 — what changed").

## How the rules were kept

**Data integrity**
- **Missing is not zero.**
  - The shared chart breaks its line and shades "No data" for empty periods.
  - The weekly-hours chart keeps weeks with no entries as missing.
  - The income and spending bars hatch months with no transactions.
  - Averages use only complete months or weeks that have data, and say so.
- **Future and not-due never count as missed.** The planner doesn't count days off. Recurring occurrences that are skipped don't count. Reminders skip what's already done.
- **Facts stored, the rest calculated.** Balances on dates and time entries are stored; net worth, trends and weekly hours are calculated and labelled "calculated".
- **Sample data:**
  - Explore mode is per tab, and record writes are refused before they leave the page.
  - New records made there get `demo_` ids.
  - Once real use begins, samples never come back on their own.
- **Insights** are patterns between two groups of days, with at least 5 days in each and a minimum effect size. They never claim a cause and never read journals.

**Privacy and security**
- **Private groups** (journal, decisions and private items, finance, relationships, travel) stay out of the backup link, the Google Sheet and browser copies unless allowed per group.
  - One tested filter (`stripPrivate`) serves all of them and records what it left out.
- **Calendar subscriptions are read-only, and their addresses never reach the browser.**
  - The server accepts https on port 443 only, with no credentials in the URL.
  - It rejects private and loopback addresses at connect time and limits redirects, time and size.
  - Subscribed events can't be edited (409).
- **The Automation Center** shows only masked tokens, never a feed address. The browser check confirmed an upload token isn't anywhere in the page.
- **No AI:**
  - No journal or record is sent to any AI service.
  - The optional Anthropic key (food estimates only) is off unless the owner adds it.
  - The intelligence engine runs in the browser.
- **No bank:** no bank passwords and no fake connections. Bank connectors are listed as "Not set up" with what each would need.
- Health safeguards are unchanged.

## Verification

- **Unit and integration tests:** `npm test`, 402 passing, 0 failing.
  - New suites: `hqintegrity`, `hqmoney`, `hqsetup`, `hqfeeds`, `hqwealthintel`, `hqinsights`, `hqautomation`, `lighttheme`, `syntax`.
  - Additions to `hqtime` and `hqmind`.
- **Browser checks for each milestone** (Playwright, scratch data files, sample mode plus a real-data and an HQ-only server) at 1440 and 390, plus 1280 for M7–M9:
  - every scenario in the milestone sections of `DEVELOPMENT_PROGRESS.md` was exercised;
  - no page errors.
- **Smoke test (`npm run smoke`):**
  - 44 pages × 4 passes (1440 dark, 1280 light, 390 dark, 390 light);
  - checks for page and console errors, sideways scrolling, headings and the theme;
  - quick add, the palette, a record form and the theme switch.
  - Result: all passed.
- **Large data (`npm run smoke -- --large`):** 5,024 transactions, 1,501 events, 3,000 time entries, 800 tasks and 400 journal entries.
  - Median page draw ~28 ms; slowest page (Time log) ~95 ms.
  - Palette search ~8.5 ms per keystroke across every record.
  - All passed.
- **Sample mode:** median ~29 ms; Health → Forecast is the slowest at ~400 ms (existing Health code).
- **Touch:** a finger dragged across the net worth chart scrubbed March → December, and the Overview editor reordered sections by touch. Tested with emulated touch events on an iPhone 13 profile.

## Deployment
- Every milestone was pushed to `claude/trusting-bardeen-kysq1o` after its tests and browser checks; Railway auto-deploys that branch.
- This session can't see Railway, so the deploys themselves weren't observed. After a deploy, the Automation Center on the live site is the quickest check of what's connected.
- Version: `package.json` 1.0.0 (unchanged; the project doesn't version releases). The exact commit of this archive is at the end of this report.

## Known limitations
- A save queued while offline is resent as it was; the last save wins.
- A few Health-side writes (achievement acknowledgements, push subscription) aren't counted by the saving pill. They aren't record data.
- `css/light-app.css` must be regenerated (`npm run light-theme`) after colour changes in `app.css`; a test enforces it. It's ~100 KB and loads in dark mode too, where it does nothing.
- The local JSON file store rewrites the whole file per write, which is slow for bulk imports of thousands of records locally. Production uses Postgres.
- The theme is saved per device, so a new device starts on System.
- Health → Forecast draws in ~400 ms with a year of sample data (Health code, left as is).
- Chart touch scrubbing was tested with emulated touch, not on a physical phone.

## Waiting on the owner (authorization, credentials, payment or a decision)

| Feature | State | What it needs |
|---|---|---|
| Bank connections (SimpleFIN, Plaid, GoCardless) | Architecture and UI ready, nothing connected | Choosing a provider, its (usually paid) account, and consent at the bank |
| Calendar subscriptions | Built and tested | Pasting a calendar's secret iCal address (Calendar → Calendars) |
| Writing to Google or Outlook calendars | Not built | Approval to register an OAuth app and connect an account |
| AI food estimates | Off | An Anthropic API key (paid per use) |
| AI over journals or records | Not built, by design | Informed permission; currently nothing is ever sent |
| Off-site copy of private groups | Off | The owner allowing a group in Settings → Ash HQ → Off-site copies |
| Push notifications | Ready | Allowing notifications on each device |
| Apple Health | Ready | An upload token pasted into Health Auto Export |
| Business metrics from Specular HQ | Manual entry | A decision on an export or import format, if wanted |

## Decisions made without asking (routine)
- The Automation Center is its own page (`#/automation`), linked from the rail, Settings and the Setup Center, rather than another long Settings section.
- The theme is per device, defaulting to System.
- The Health stylesheet's light colours are generated, not hand-edited, to keep the stable Health CSS and the dark theme unchanged.
- Calendar subscriptions use the secret iCal address instead of Google's OAuth API: the same read-only view without registering an app.
- The smoke test isn't wired into CI: the project has no CI, and the owner asked for no new infrastructure. It runs anywhere Playwright is installed.
