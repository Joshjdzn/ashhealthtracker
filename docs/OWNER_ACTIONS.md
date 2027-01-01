# Owner actions (after Sprint 11)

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
