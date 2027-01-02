# Owner actions (after Sprint 12)

## Release policy: one-time setup
Backups, checks, deployment and the confirmation that an update is live now run by themselves
(`docs/DEPLOYMENT.md`, `docs/AUTOMATED_BACKUPS.md`, `docs/DISASTER_RECOVERY.md`). Everything that needs you is here,
once; after that nothing recurs.
1. **Recovery kit and Google Sheet script**, if not done yet: the two steps under "automatic backup and disaster
   recovery" below.
2. **Optional, your decision (may cost):** Railway → your Postgres service → **Backups**, Railway's own volume backups.
   Check what's on and what your plan charges for backup storage.
3. **Optional:** Railway → the Ash HQ service → Settings → **Wait for CI**, once the "checks" workflow shows green on
   GitHub (repository → Actions). Railway then deploys only commits that passed CI. Without it, the release script's
   checks and Railway's deploy gate still run.
4. **Make the GitHub repository private (important).** It is public today: anyone can read the code, the docs and your
   saved briefs (`docs/queue/`, real names replaced), though no records, backups, keys or secrets are in it (the
   release's secret scan checks every push). GitHub → the repository → Settings → General → Danger Zone → Change
   visibility → Private. Railway keeps deploying a private repository through its GitHub app. Keep it without
   collaborators, and the Railway project with only you as a member: nobody at Specular HQ needs access to either.
   Until then every release prints a warning. What was public before stays in anyone's earlier copies.

## New: automatic backup and disaster recovery
Backups, verification and the deployment gate run by themselves: you don't need to back anything up before an update.
Three things need you once (`docs/BACKUP_AND_RECOVERY.md`):
1. **Store the recovery kit**: Settings → Security & data → Data protection → Download kit. Keep it in your password
   manager (or printed), then press "I've stored it". It opens the encrypted off-site copies; it's in no backup.
2. **Update the Google Sheet script** so the sheet keeps the weekly encrypted copy: same section → Google Sheet copy →
   Show script → paste it over the old one in the sheet's Apps Script → run `setup` once.
3. **Optional, your decision:** Railway → your Postgres service → **Backups**. Railway's own daily, weekly and monthly
   volume backups. On Pro and Enterprise plans, template databases start with all three on. Check what's on and
   what your plan charges for backup storage. Ash HQ can't switch it on.

## New in Sprint 12
1. **Check the deployment** (two minutes): sign in, open **Deployment check** (⌘K → "deployment"), follow
   `docs/PRODUCTION_VERIFICATION.md`. If "couldn't be read" shows anything above 0, stop and don't change keys.
2. **Connect Specular HQ** when you're ready: Connections → Ecosystem → Specular HQ, the seven steps, and Specular's
   own `ECOSYSTEM_BRIDGE_LIVE=on`. Both sides need keys you create in each app; nothing is shared until you choose.
3. **Optional, off until you choose:** weather (Personalize → Weather), spoken replies (Personalize → Spoken replies),
   Opportunity Radar feeds (Lifestyle → Opportunities → Add a feed).
4. **Try it on your iPhone and iPad:** nothing was tested on real Apple hardware. Worth a look: the iPad layout, the
   phone held sideways, Scan a receipt or booking, and asking Ask Ash by voice.

# Earlier (after Sprint 11)

What needs you, in order. Nothing here asks you to paste a password, key or token into a conversation. The keys you create stay in Ash HQ's own screens.

## Required now
1. **Approve the deploy.** The sprint is committed on `claude/trusting-bardeen-kysq1o`; Railway deploys that branch when it's pushed. Every deployment is now backed up and verified first by the deployment gate, so no manual backup is needed. Every change is additive (new record kinds and settings with defaults), so existing data reads unchanged and nothing needs migrating.

## Live cross-platform (when the other apps exist)
2. When Specular HQ or Entertainment OS implements `ecosystem-bridge/1` (`docs/ECOSYSTEM_BRIDGE_HANDOFF.md`): Ash HQ → Ecosystem → that app → address, paste the key it issues, **Check**, choose what to receive, then **Contract check**. The check says exactly what passed, failed or couldn't be tested. Until then the bridge is proven only against mocks.

## Optional: Apple
3. **Shortcuts and widgets today:** Privacy & security → Devices & sessions → *Shortcuts, widgets and apps* → make a key (glance, capture) and follow `docs/NATIVE_COMPANION.md`. No Apple Developer account is needed.
4. **A native iPhone app** is a design only (not compiled). Whether to build it, and whether to join the paid Apple Developer Program, is your decision.

## Optional: AI
5. **Ask Ash** stays off until you switch it on (Ask Ash → What Ash may see), with the Anthropic key in Settings → Food lookup. New this sprint: "Things to keep in mind" (your own notes, sent with each question while on) and saved conversations (only when you press Save).

## Recommended later
6. Try **Dashboards** (Overview → Dashboards: start from a template) and **Your fields** (add a field to trips, restaurants or home items). Both are optional; the Overview needs no setup.
7. If you use Ash HQ offline, check **Personalize → Offline on this device** (on by default; private groups are kept offline only if you allow them on that browser).
8. Set a saved report to repeat (Analytics → Saved reports → Weekly or Monthly) if you'd like a Monday or 1st-of-the-month nudge.

## Already done (don't repeat)
- Sign-in, two-step, passkeys, encryption, backups, Google connections and Apple Health ingest are unchanged and keep working. TOKEN_KEY and the encryption keys weren't touched.
