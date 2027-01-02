# Everyday friction audit (Sprint 12 §7)

The 13 tasks the brief named, done in the running app (Chromium, 1440 wide, sample records), starting from the
Overview. An **interaction** is one click or tap, one key press that acts (Enter), or one field typed into. The script
is `audit12.mjs` in the review archive's evidence; its log is `evidence-ux-audit.log`. Every path was checked to reach
the right editor or page.

| Task | Now | Path now | Before this sprint |
|---|---|---|---|
| Record an expense | 4 | Overview chip → amount → merchant → Save | 4 (unchanged) |
| Log a payment with someone | 4 + Save | Quick add → *Log a payment with someone* → amount → who | No way to start one: payments came only from a Venmo import or by editing an existing one |
| Create a loan | 4 + Save | Quick add → *New loan* → name → amount | 5 + Save: Wealth → Loans & debt → New loan → name → amount |
| Add a People note | 2 + typing + Save | Quick add → *Log a moment with someone* | unchanged |
| Create a calendar event | 3 | type "Dinner with Sam Friday 7pm" in the Overview box → Enter (date and time read from the words) | unchanged |
| Capture an idea | 3 | Overview capture box → type → Enter | unchanged |
| Review the upcoming week | 2 | Quick add → *Review the week ahead* | 2 on desktop (Calendar → Week); 4 on a phone (More → Time → Calendar → Week) |
| Prepare for a trip | 2 | Travel → the trip (readiness, preparation and packing on its first tab) | unchanged |
| Find a document | 3 | ⌘K → type → Enter | unchanged |
| Review subscriptions | 2 | Quick add → *Review subscriptions* | 2 on desktop; 3 on a phone (More → Wealth → Subscriptions) |
| Add a memory | 2 + typing + Save | Quick add → *Log a moment with someone*; a trip's highlights are on its Memories tab | unchanged |
| Complete a personal procedure | 2 + one tap per step | Quick add → *Start a procedure* → Start | unchanged |
| Review an imported business commitment | 2 | Quick add → *Business from Specular HQ* (also in the morning briefing) | 4: More/Settings → Connections → Ecosystem → received |

## What changed
- **New one-step starts** (`js/hq/friction.js`): a payment with someone, a new loan, the week ahead, subscriptions,
  business received from Specular HQ. All are in Quick add and the ⌘K palette (with search words like "venmo",
  "iou", "recurring").
- **A confusing duplicate removed:** Quick add showed two identical "Scan a document" buttons (two actions shared the
  id `scan`). They're now *Scan a receipt or booking* (reads the text on the device) and *Keep a document photo*
  (files the photo in Documents).
- **Layout friction removed** (the design pass): on phones the sample notice no longer fills the first screen, page
  summaries are two lines, the current tab stays in view, and the Overview's capture box fits the screen (it used to
  run past the right edge). On tablets the content gets the full width.

## What stayed, on purpose
- Money is only ever recorded. Every save of an amount is a deliberate Save; nothing pays, transfers or cancels.
- Sensitive settings still ask for a recent sign-in (`recent()`); the owner's confirmation before widening what's
  shared with another app stays.
- Dictation and spoken replies each explain themselves once per device before the browser asks for the microphone.

## Not measured here
Phone timings with a real keyboard, VoiceOver on a real iPhone, and the PWA added to a Home Screen on real hardware.
