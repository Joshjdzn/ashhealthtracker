# Ash HQ: working notes for Claude Code

Ash HQ (formerly Ash Health Tracker) is a **single-user personal operating system** with departments: Overview, Health, Appearance, Time, Mind, Wealth, Lifestyle and Goals. It belongs to one owner, for private use, and has no multi-user, billing or public sign-up.

Sprint progress lives in `DEVELOPMENT_PROGRESS.md`. Read it first when resuming.

## The owner's standing preferences
- **Simplify their life.** Automatic wherever possible, manual entry as the fallback, no redundant input. It should not become another system to maintain.
- **Track, analyse, explain and recommend,** but never make major decisions for them.
- **Desktop and mobile matter equally.** The site is an installable PWA.
- **Configurable, not hardcoded:** schedules, routines, finances, goals, habits and categories all live in settings.
- **Keep Specular HQ (the business platform) separate.** Only selected business metrics come in (`bizmetric` records), entered manually or imported.
- **Make routine decisions independently and keep going.** Ask only about things that need personal information or permission: bank connections, credentials, real balances, external calendar write access, sending journals to AI, paid services, destructive operations.

## Architecture (keep it)
- **Server:** Node `http` with no framework (`server/app.mjs`), plain ES modules and no build step.
- **Storage:** Postgres JSONB on Railway (`days`, `meta`, `items`, `snapshots`, `photos`), or one JSON file locally.
- **Frontend:** `index.html` + `js/*.js` + `css/*.css`. Each page's HTML is a string from `PAGES[page].render(ctx)`, written into `#view` by `render()` in `js/app.js`.
- **Events:** delegated through `data-act` (the `ACTS` map) and `data-form` (the `FORMS` map). Dialogs are `#paneldlg` (via `openPanel`), `#log`, `#fooddlg`, `#palette` and `#quickdlg`.
- **Ash HQ code lives in `js/hq/`:**
  - `records.js`: the schema for every new record kind, `cleanRecord`, HQ settings (`cleanHQ`) and privacy groups.
  - `recur.js`: dates, recurrence rules, routine due-state.
  - `registry.js`: where departments register pages, acts, forms, panels, hooks and quick actions; also the save, delete and patch helpers.
  - `depts.js`: departments and their pages. `icons.js`, `kit.js` (UI pieces and the form builder) and `forms.js` (form layouts per kind).
  - `shell.js`: rail, quick actions, palette, keyboard shortcuts.
  - One module per department, plus `intel.js`.
- **New record kinds** are stored as items (`PUT /api/items/:kind/:id`). Kind names must be lowercase letters only. Adding one means a schema in `records.js` only; the server, backups, export and import pick it up from `KIND_IDS`.
- **HQ settings** are meta key `hq`, written with `PUT /api/hq` and cleaned by `cleanHQ`.
- **Health code is stable.** Don't rewrite it for tidiness. Keep its routes (`#/today`, `#/weight`, `#/grooming`, `#/reading`, …), the auth cookie, `/api/ingest` and the backup formats unchanged.

## Data integrity rules (non-negotiable)
- Missing is not zero, and missing is not failure.
- Future items aren't done. Cancelled, paused, optional or not-yet-due items never count as missed.
- Store facts (completions, entries, balances on a date) and calculate the rest, so changing a goal never rewrites history.
- Calculated, estimated and recorded values are labelled as such. Demo/sample records (id prefix `demo_`, only in sample mode) are never saved and never mixed with real data.
- Health safeguards stay: nothing encourages under-eating, excessive exercise or unsafe hydration. No medical, psychological or relationship judgements. Journals are never scored.

## Privacy and backups
- Backups use explicit lists: `DATA_META` and `DATA_ITEMS` in `server/backup.mjs` (`DATA_ITEMS` includes every HQ kind). When adding persistent data, confirm it's in backups, export, import and restore.
- Sensitive groups (journal, private decisions, finance, relationships, travel) are **left out of the off-site backup link and the Google Sheet** unless the owner allows them under Settings → Privacy & data (`hq.privacy.offsite`).
- Never expose credentials in responses, client code, logs or archives. External integrations must be read-only, show their connection status and be revocable. Never fake a connection.

## Workflow
1. Read the code involved.
2. Implement.
3. Run `npm test` (node:test, about 6 seconds).
4. Check in a browser with Playwright at desktop (1440) and phone (390) widths, using a scratch `DATA_FILE` in sample mode.
5. Update the docs.
6. Commit.
7. Push only stable, verified milestones to `claude/trusting-bardeen-kysq1o`: Railway auto-deploys that branch to production.

There are no pull requests or review gates.

## Design principles
- Bespoke and premium, not a dashboard template.
- Each department has an accent (`--a-<dept>` tokens in `css/theme.css`).
- Motion is purposeful and interruptible, and respects reduced motion.
- Phone layouts are designed for phones: bottom tab bar, sheets, 16px inputs, safe areas.

## Mandatory review archive
At the end of every sprint or major review checkpoint, produce **`ASH_HQ_SPRINT_<NN>_REVIEW.zip`**. Increment `NN` each sprint and add `_r2` and so on for revisions within one. Its structure:

```
ASH_HQ_SPRINT_NN_REVIEW/
  PROJECT_OVERVIEW.md
  SPRINT_REPORT.md
  DEVELOPMENT_PROGRESS.md
  project/
  screenshots/{desktop,mobile,interactions}/
  screenshots/INDEX.md
  recordings/   (optional)
```

- `project/` is the sanitized source, from `git archive HEAD` with personal values removed.
- Screenshots use sample data only.
- Exclude secrets, `.env`, real data, backups, git history and `node_modules`.
- Scan the archive for secrets before delivering it.

The owner hands this archive to ChatGPT for independent review, so it must be complete and current.
