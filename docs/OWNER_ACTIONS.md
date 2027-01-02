# Owner actions (after Sprint 12)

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
1. **Approve the deploy.** The sprint is committed on `claude/trusting-bardeen-kysq1o`; Railway deploys that branch when it's pushed. If you'd like a fresh backup first: Settings → Backups → Back up now. Every change is additive (new record kinds and settings with defaults), so existing data reads unchanged and nothing needs migrating.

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
