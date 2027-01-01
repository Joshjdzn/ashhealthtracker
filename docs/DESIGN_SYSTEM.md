# Ash HQ: design and motion system

The reference for how Ash HQ looks and moves. Sprint 05 added it; the code is the source of truth (`css/theme.css`, `css/os.css`, `js/motion.js`).

## The idea

Ash HQ is a private operating system, not a dashboard template. It aims to feel like a well-made instrument: quiet surfaces, one clear accent per department, numbers set like readouts, and motion only where it explains what happened.

- **Identity** lives in `css/theme.css`: colour, type and the shell (rail, tab bar, dialogs). `css/light-app.css` is generated from `css/app.css` by `node scripts/light-theme.mjs` (a test checks it's current), so the Health pages follow the light theme without a second hand-written copy.
- **The system** lives in `css/os.css`, loaded after `theme.css`: spacing, elevation and motion tokens, and the interactive pieces built from them (widgets, the reservoir, rings, checks, skeletons, the Life Map, capture, briefings, cash flow, Personalize). Everything there is written in tokens, so both themes follow.

## Colour

| Token | Use |
|---|---|
| `--bg`, `--s1`…`--s4` | Page, then surfaces from resting to raised |
| `--t1`…`--t4` | Text: primary, secondary, tertiary, faint |
| `--line`, `--line2`, `--line3` | Hairlines, from faint to clear |
| `--acc` | The current page's accent (set from the department) |
| `--ok`, `--warn`, `--bad`, `--calm`, `--water` | Meaning: done, needs attention, a problem, neutral, hydration |
| `--a-overview` … `--a-inbox` | One accent per department, redefined for the light theme |

Department accents: Overview (warm parchment), Health (coral), Appearance (rose), Time (sky), Mind (violet), Wealth (gold), Lifestyle (mint), Goals (amber), Inbox (teal). An accent marks where you are and what's yours; it isn't used for decoration. Charts use the accent for the subject and `--ok`/`--warn` only when a value carries that meaning.

## Type

- **Geist** (`--font`) for everything you read and use, with tabular figures for numbers.
- **Instrument Serif** (`--serif`) only for page titles and dialog titles: the one expressive note on each page.
- Numbers that matter use the `--num-xl`, `--num-l` and `--num-m` sizes, weight 620–650, tight tracking.
- Labels are sentence case. No all-caps eyebrows.

## Space, shape and depth

- Spacing: `--sp-1` (4px) to `--sp-8` (64px) on a 4px base. Cards use 16–24px inside.
- Radii: cards `--r` (about 18px), controls 10–12px, pills `--r-pill`.
- Elevation: `--el-1` (a resting card's edge), `--el-2` (raised), `--el-3` (hover, open), `--el-4` (floating: drawers, the Life Map's details). Shadows are tinted by the theme's `--shade`, never a flat grey.

## Components (in `css/os.css` unless noted)

| Piece | Class | Notes |
|---|---|---|
| Segmented control | `.seg` (buttons or links), `.seg.sm` | `aria-pressed` or `.on` marks the choice |
| Ring | `.oring` (`ring()` in `js/hq/widgets.js`) | Draws from `stroke-dashoffset`; the motion engine morphs it |
| Meter | `[data-fill]` with an inline width | Grows from where it was |
| Column | `[data-fill="up"]` / `[data-fill="down"]` with an inline height | Grows from the zero line (cash flow) |
| Liquid reservoir | `.reservoir` (`reservoir()` in `js/checkpointview.js`) | `--p` 0–1 sets the level; other drinks are a second layer |
| Animated check | `.ck` | Pops and draws when it's the thing you just ticked |
| Widget card | `.w` (`frame()` in `js/hq/widgets.js`) | Header, body, source line, one action |
| Skeleton | `.skel` | Only while something is actually loading |
| Switch | `.switch` with `role="switch"` | |
| Chip | `.srcchip`, `.ix-chip`, `.cap-chip` | Filters and quick adds |

Phones: below 760px the command center is one column, the rail becomes the bottom tab bar, dialogs become sheets, inputs are 16px, and on touch screens (`pointer: coarse`) small controls get an invisible hit area of about 40px and segmented controls and chips get taller.

## Motion

### Principles

1. **Motion explains a change.** A number rolls from its old value, a meter grows from its old length, the water rises. Nothing moves to decorate.
2. **Entrances play once.** A new page powers on (panels rise in reading order, numbers count up). Redrawing the same page never replays it; only what changed animates.
3. **Short and interruptible.** UI motion is 140–520ms with a strong ease-out (`cubic-bezier(0.23, 1, 0.32, 1)`). The water level takes 900ms because it's a physical metaphor. Transitions retarget from where they are, so a quick second tap doesn't restart anything.
4. **Celebrate only what's earned.** A ring of light for a completed goal, a milestone reached or a genuine personal record (it has to beat an earlier session of the same lift). Never for logging in, never on a timer, never looping.
5. **Keyboard actions don't animate.** The ⌘K palette, the inbox's j/k, and the calendar's Alt+arrow moves are instant.
6. **Respect the person.** The device's reduce-motion setting always wins. Personalize → Motion offers Full, Subtle and Off, saved per device.

### Tokens

| Token | Value | Job |
|---|---|---|
| `--dur-press` | 140ms | Press feedback (`--press: scale(.97)`) |
| `--dur-1` | 160ms | Colour and hover |
| `--dur-2` | 220ms | Small state changes |
| `--dur-3` | 320ms | Dialogs, drawers |
| `--dur-4` | 520ms | Meters, rings, columns |
| `--dur-5` | 900ms | The water level, the "changed" glow |
| `--stagger` | 45ms | Between panels on a page's entrance |

Subtle shortens `--dur-3` to `--dur-5` and drops the stagger; Off makes every animation and transition land immediately.

### The engine (`js/motion.js`)

Pages are HTML strings redrawn on every change, so motion wraps each draw:

- `beforeDraw(view, page)` remembers every number, meter, ring and water level, keyed by the nearest element with an `id` plus its position.
- `afterDraw(view, page)` either powers on a new page, or animates only the values that changed: `roll` for numbers, `morphFill` for meters and columns, `morphRing` for rings, `morphLevel` for the water (with one ripple when it rises). A card holding a value that went up glows once (`.changed`).
- `flash(selector)` makes the thing you just ticked pop after the next draw.
- `celebrate(el)` draws the milestone ring.
- `motionLevel()` and `setMotion(level)` read and set the intensity; `js/theme-boot.js` applies it before the first paint.

Opting in takes an attribute: `data-count` (a number), `data-fill` (a bar; `up`/`down` for columns), `.oring .arc` or `data-ring` (a ring), `data-level` with a `.liquid` inside (a level).

### Sprint 08 additions (`js/motion.js`)
- **Page changes:** `pageTransition(draw)` cross-fades between pages with View Transitions, only when the page itself changes (same-page redraws stay synchronous so typing and ticking never wait). Without browser support, or with reduced motion, it just draws.
- **Dialogs and sheets:** `initDialogs()` wraps `HTMLDialogElement.close` so every dialog leaves with a short fade and drop; reopening mid-exit works. `initSwipe()` lets a phone sheet follow a finger down (touch events; the non-passive move listener exists only during the gesture) and close past a threshold, or spring back.
- **Lists:** `flipRects`/`flipFrom` glide rows to their new places after a redraw (`[data-flip]`, `[data-flip-list]`, `.hq-list`, `.tlist`, `.ac-list`, `.txl`, `.ix-list`, `.tv-grid`), so filtering, sorting and completing read as movement, not a jump.
- **Feedback:** success toasts draw a check (`toast()` in `app.js`, recognised by wording; failures never get one). Chart lines draw in (`pathLength="1"`). Pages and panels that wait on the server show skeletons (`skeleton()` in `kit.js`, and one in `index.html` before the app loads).
- **Calendar:** the Plan tray lifts a task under the pointer and highlights the slot it will land in; phones swipe between days.

### Layout changes (`js/hq/ccgrid.js`, Sprint 05.1)

The command center packs its cards (each takes the height it needs), and every layout change is animated with FLIP: the grid remembers where each card was (`snapshot`) before the change redraws the page, then each card glides from there (`play`, 340ms, ease-in-out). A card that grows opens out with a clip-path instead of stretching its content; a removed card fades and settles first (`leave`, 170ms); a new one settles in. Dragging lifts the card (shadow `--el-4`, scale 1.015) under the pointer, the others glide out of its way as it passes, and a dashed slot marks where it will land. Off or reduced motion: everything lands at once.

### Feedback and charts

A widget's quick action confirms once after it saves (the pressed button rings, `tap-ok`). Mini-charts answer hover, touch and keyboard focus through the app's tooltip and dim everything but the point you're on. The Life Map uses level of detail: zoomed out, second lines and milestone names step back and return on zoom, hover, focus or selection; the path from you to what's open is drawn brighter.

### Where it shows

| Moment | What moves |
|---|---|
| Adding water | The reservoir's level rises with a single ripple; the number rolls; the card glows |
| Ticking a habit | The check pops and draws; the week meter grows |
| Changing a filter (cash flow, goals) | Columns and meters grow or shrink from where they were |
| Rearranging widgets | The card lifts and follows the pointer, the others glide out of its way, a dashed slot shows where it lands; moves, resizes, additions and removals glide too |
| Completing a goal or milestone | One ring of light |
| A personal record | The toast and one ring, only when it beats an earlier session |
| Opening the Life Map | Connections draw outward; zoom and pan glide to a node |
| Changing page | The rail's pill glides; the old page cross-fades into the new one (Sprint 08) |
| Closing a dialog or sheet | It fades and drops; on phones, a sheet follows your finger down |
| Completing a task, filtering a list | Rows glide to their new places |
| Saving | The toast draws a check |

## Writing

Plain words, sentence case, active verbs. A button says what happens ("Save working hours"), the confirmation uses the same verb ("Working hours saved"). Empty and unavailable states say what's missing and how to fill it; they never show a zero for something that wasn't recorded.
