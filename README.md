# Ash HQ

A single-person operating system for one owner: Health, Appearance, Time, Mind, Wealth, Lifestyle and Goals in one private, installable web app. It tracks, explains and suggests; it never makes decisions for you. Formerly Ash Health Tracker: every Health page, route and data format carries on unchanged.

A small Node server (no framework, no build step) serves the app behind a password, stores everything in Postgres (or one JSON file locally), and takes Apple Health data from your iPhone at `/api/ingest`. Two dependencies: `pg`, and `@anthropic-ai/sdk` for the optional AI food estimates.

```sh
npm install
npm start        # http://localhost:5173: no password, log kept in data/local.json
npm test         # node:test: calculations, parsing, the server's auth, API, backups and privacy rules
```

## Departments

| Department | Pages |
|---|---|
| **Overview** | A command center of widgets that act on your records (water, habits, steps, sleep, focus, spending, inbox, capture and more); add, remove, resize and rearrange, with separate desktop and phone layouts · **Briefing** (morning, evening, the week) · **Weekly review** |
| **Health** | Today, Weight, On track?, Nutrition, Fitness, Sleep, Steps, Hydration, History (details below) |
| **Appearance** | Grooming routine |
| **Time** | Dashboard with insights · Calendar (day/week/month/agenda, drag and resize or Alt+arrows, add in plain words, .ics import) · Tasks · Time log with a live timer · Plan & review · Leverage |
| **Mind** | Dashboard with a meditation timer · Reading · private Journal · Learning with spaced review · Decisions |
| **Wealth** | Dashboard (net worth, cash flow) · Accounts · **Cash flow** (months, accounts, categories against your usual month) · Transactions with CSV import · Budget & bills · Savings goals · Scenarios |
| **Lifestyle** | Dashboard · Home care and maintenance · Supplies and checklists · Admin and renewals · Travel · People and experiences |
| **Goals** | Goals with horizons, subgoals, milestones and revisions · Habits linked to existing data · **Life Map** · **Year plan** · Achievements |

Across the app: a ⌘K / Ctrl+K command palette, quick add (Q) with quick capture (type anything, file it later), department jumps (G then a letter), notifications for every department (private ones discreet), **Personalize** (theme, motion, clock, your day, layouts, departments, calendar and briefing preferences), and Settings → Ash HQ for your name, departments, privacy and what may leave the server. Look and motion are described in `docs/DESIGN_SYSTEM.md`.

Working notes for contributors are in `CLAUDE.md`; sprint status is in `DEVELOPMENT_PROGRESS.md`.

## Privacy

Journal entries, decisions, money, people and trips are left out of the read-only backup link and the Google Sheet unless you allow each group in Settings → Ash HQ. Server backups and your own exports keep everything. No bank logins are asked for and no connection is faked; no Ash HQ record is sent to an AI service.

## Health department

### What's on it

| Page | What it shows |
|---|---|
| **Today** | **Recovery** at a glance (well recovered / moderate fatigue / recovery recommended / not enough data) with a 10-second check-in (soreness, fatigue, motivation, energy) · Goals hit as *5/8* (percentage second) with a **Finish today** list of what's left per goal · **Next unlock** (the one achievement realistically closest, with its reward) · **supplements** checked off one by one · stat cards · calorie ring with the success zone · macros · today vs your 14-day average · week grid (hit / missed / no data / in progress) · streaks · **this week** review (biggest win, biggest gap, change vs last week) · **consistency** (last 7 / 30 / previous 30 days) · **insights** once there's enough history · goal journey · weekly weight |
| **Weight** | Daily weigh-ins with the 7-day average as the main line · 7-day average, 30-day change, lb/week and trend · an estimated goal date, only once the data supports one · **Metabolism & energy balance**: adaptive maintenance estimate with its range and confidence, intake from complete days, deficit, a suggested calorie target you can accept or decline, plateau check · **Body composition**: body fat with its likely range and how it was arrived at (DEXA, Bod Pod, calipers, smart scale, Navy tape estimate…), fat and fat-free mass, waist-to-height, progress toward your target with timelines to 15 / 12 / 10%, what waist, weight and strength say together, milestones · **Measurements** (waist, neck, chest, shoulders, hips, arm, thigh; inches or cm) against weight · **Progress photos**, private, front / side / back, side by side or with a before/after slider |
| **On track?** | Ahead / on track / slower than planned / possibly too aggressive, from your measured pace against your planned one (and your target date) · where you're likely to be in 1, 3, 6 and 12 months (weight, body fat, fat and lean change, with ranges) · when 15 / 12 / 10% and your goal weight are likely · the projection charted against your weigh-ins, plus what the model expected six weeks ago · **what if** sliders for calories, lifting sessions, steps and protein, diet breaks and maintenance at the goal · what would help most, with its effect |
| **Nutrition** | The **food diary** (breakfast / lunch / dinner / snacks, fast search-or-describe entry, every entry editable, and **placeholders** — just the macros, for eating out) · daily summary as *current / target — remaining* · **weekly calories** (weekly target, logged, target remaining, average available per remaining day, pacing chart) · trends from **complete** food days · food history meal by meal · **My foods** (recent, favorites, frequent, custom, meals) · **Portion calculator**: a 0–1,000 g slider (25 g steps) and a gram box per recipe, every number updating as you slide, combined totals, calories and protein left today against your targets, protein efficiency (kcal per gram of protein), reset to default portions, saved combinations, and one tap to log it all · **Recipes**: ingredients (raw / cooked / dry, typed in or looked up so they rescale), the cooked weight of the whole pot → per 100 g, estimates marked, batches that keep their own numbers (12 oz of pasta one week, 14 oz the next), duplicate, favorite, archive, and a grocery list that combines ingredients across recipes and takes off what you have |
| **Fitness** | Active calories / exercise / steps rings · this week's workouts, minutes and calories · **Muscle recovery**: a front and back body map of 23 muscles (abs: lower, obliques, upper · arms: biceps, forearms, triceps · back: lats, lower, mid, traps · chest: lower, mid, upper · legs: abductors, adductors, calves, glutes, hamstrings, quads · neck · shoulders: front, rear, side delts), each Fresh, Recovering or Sore in deepening reds, from the last week's lifts and cardio — 3–4 hard sets leaves a muscle mostly spent for the first day; big muscles are back in about 3 days, small ones in about 2, and sessions close together stack · **Strength**: the week against your training plan, sets you log (or **repeat a past session** and adjust it, or **read a photo of your log** from another app — Claude reads each exercise and set into the form for you to check, using the Anthropic key in Settings → Food lookup), volume and new bests · a week view of workouts as blocks by time of day · exercise per week · workout mix · six months of activity · recent workouts · **Strength & muscle preservation** (status, strength index vs body weight, protein, what to watch) · **Progressive overload** (per lift: est. 1-rep max, six-week trend, ready to add weight / build reps / stalled) · **Training volume & recovery** (sets a week per muscle group, the past seven days as Push / Pull / Legs, rest days, sleep) · **Recovery & readiness**: sleep, resting HR and HRV against your own baseline, training-load spikes, days without rest, lifting performance, deficit and protein, check-ins — with what to do today, the last four weeks, and trend charts |
| **Sleep** | Bedtime → wake bars from your own logs, with your target window behind them, and average bedtime, wake, spread and nights on schedule |
| **History** (was Calendar; `#/calendar` is now the Ash HQ calendar) | Each day shaded by goals hit; days with no data look empty rather than failed. Click a day for everything logged that day and where each number came from. |
| **Achievements** | The trophy room: 5 badge families × 5 tiers (Weight Loss, Iron, Training Consistency, Nutrition Consistency, Complete Days), progress toward each, unlock dates (or "earned historically" when the date can't be known), what's up next and why, and **rewards you choose** — upcoming, ready to claim, claimed |
| **Settings** | Goals (incl. weekly calories and estimated maintenance), Apple Health (sync status, upload tokens), data sources, **food lookup** keys, **training plan**, **supplements**, **achievement tiers**, dashboard defaults, password, backup, and the review of older entries |

## Where each number comes from

Every stored day keeps each source in its own bucket, `{ manual, apple, legacy }`, and `js/sources.js` decides which buckets each metric may read:

| Metric | Source |
|---|---|
| Calories, protein, carbs, fat, fiber | **Manual only** |
| Sleep (bedtime → wake) | **Manual only** |
| Supplements | Manual only |
| Steps, active calories, exercise minutes | Apple Health, or a value you type (yours wins that day) |
| Workouts | Apple Health's workouts, ones you add yourself (**+ Add** on Today's card, **Add workout** on any day, or on Recent workouts — type, start, minutes, optional calories and distance; tap one of yours to edit or delete it), or your "worked out" tick. One Apple Health also sends for the same time is shown once, as Apple's. Adding one doesn't change the day's exercise minutes or active calories (no double counting) — type those in Edit log if Apple missed them too |
| Weight | A weigh-in you type, else Apple Health's |

Apple Health can't reach a manual-only metric: `/api/ingest` drops food and sleep before anything is stored, and the Apple bucket only accepts the fields above. One exception you can switch on: **Settings → Apple Health → Sleep from Apple Health → Fill gaps** (off by default). Then Apple's nights are stored in the Apple bucket (`sleepBed`, `sleepWake`, and the Watch's `asleepMin` estimate, filed on the day you woke) and fill only the days you haven't logged sleep for, marked as Apple's. A night you log always wins, so a day never has two; achievements still count only nights you logged; switching it off hides Apple's nights again without deleting anything. Days saved before this existed were moved to `legacy` and their food and sleep are left out of every number until you sort them in **Settings → Review older entries**.

Food is itemised in the diary (`manual.foods`, each entry with its numbers frozen at the amount you logged and where they came from). Older days keep their typed totals as a "quick add"; a day's food is the two added together. Lifts live in `manual.lifts`, on whichever day you pick in the lift log — any past day, so a session logged after midnight (or on the wrong day) can be put back where it belongs. Neither can arrive from Apple Health.

Supplements are a list kept with your goals (`goals.supplements`: name, dose, and the dates each applies between); each day stores a yes/no per supplement (`manual.creatine` for creatine, from before there was a list, and `manual.supps` for the rest). The Supplements goal is hit when everything due that day was taken, and a supplement only counts from the day it's added until the day it's removed, so changing the list never rewrites past days. A **placeholder** is an ordinary diary entry tagged `placeholder`: a name and the macros, with calories worked out from 4/4/9 when left empty.

**Weekly goals** (the card under Today's numbers; set them in Settings → Goals → Weekly goals) judge the whole week instead of each day, so one big dinner or one lazy day doesn't decide it. Steps, active calories and exercise minutes are weekly totals; workouts are a count of days; calories, protein, fiber and sleep are the average of the days you logged (food from complete days only); weight is this week's average weigh-in against last week's (3+ weigh-ins in each). Every goal has a margin ("give or take"): reaching the target is a hit, landing inside the margin still counts, and calories count within the margin either side. Mid-week each bar shows the week so far, the target, the margin band and (for totals) where an even pace would be, with what each remaining day needs — for calories never less than your daily range. Missing days are never zero: a total needs 5 days of data before falling short counts as a miss, an average needs 3. Steps, weight, calories and protein start switched on, following your daily targets (7 × daily steps, your calorie and protein targets, 1 lb a week) until you save your own; they're kept with your goals as `goals.weekly`. On the first day of each week a notification sums up last week ("3 of 4 weekly goals met").

**Reading** (a card on Today beside hydration and steps, and its own page). Fifteen minutes a day by default (15 / 30 / 45 / 60 or any number); minutes are all that count — a physical book, e-book, manga, comics or an audiobook all count the same, and there are no pages or pace. A session timer (start, pause, resume, stop — kept in this browser, so it survives a reload) logs whole minutes when you stop; or log minutes by hand, or tap +10 / +15 / +30 on Today. Any number of sessions a day, each optionally linked to a title (logging time on a planned title marks it currently reading). Week, month and year show time read, the average on reading days, days at goal, the current and best streak (a day or two without reading pauses it; a third ends it) and time by format. The library keeps title, author, format, status (planned, currently reading, completed, paused, dropped), where you are (page, chapter or timestamp), start and finish dates, total time read, a rating, notes and favourite quotes, and an optional cover (stored in the same private photo store, shrunk in your browser). An optional evening reminder (off by default) comes only if today's reading isn't done. Stored as `goals.reading`, per day `manual.reading` (one entry per session, merged one at a time), and items of kind `book`.

**Steps** (a card on Today beside hydration — the same checkpoint panel — and its own page in the rail). Pick 10K, 12K, 15K or any number for today's kind of day, or set targets for every day, training days, rest days, recovery days and individual weekdays (Steps → Targets & checkpoints). The day's target is: the type you set for the day yourself (rest or recovery — the same switch hydration uses, and recovery days drink like rest days), else that weekday's target, else training or rest from your plan (or a workout logged that day), else the every-day target. A change applies from that day — past days keep the target they had, and the history is listed. The daily Steps goal, its streak, the Today ring and the Fitness card all use the day's target; with no step targets set, every day uses the Steps goal from Settings → Goals, exactly as before. Checkpoints are shares of the day's target (15% by 12:00, 25% by 2:00, 70% by 4:35, 85% by 7:00, 100% by 10:00 — editable) so they scale with it. The panel shows where you stand (ahead / on track / a little behind, with a margin of 300 steps or 5%), the next checkpoint and how many minutes of walking it is at your pace (100 steps a minute by default). Being behind never means a long make-up walk: the most it suggests is about 20 minutes of walking an hour, and past that it says a short walk now and another later is plenty. Your own step count for a day (manual entry, or the day dialog) wins over Apple Health's until you switch back. Week, month and year show the average a day, days at target, total steps and the current and best streak, with days without a count left out. Optional checkpoint reminders (off by default) suggest a short walk, never a make-up session. Stored as `goals.stepPlan` (null = the Steps goal every day).

**Hydration** (a card on Today with quick-adds, and its own page in the rail showing today's %). Training days aim for 3,500 ml and rest days 2,750 ml (both changeable); whether a day is training or rest comes from your override for that day, else a workout logged that day, else your training plan, else rest — and the same day type will drive step targets. Checkpoints are cumulative (training 500 / 1,000 / 1,500 / 2,500 / 3,000 / 3,500 ml by 10:30, 12:00, 2:00, 4:35, 7:00 and 10:00; rest 500 / 1,000 / 1,250 / 1,750 / 2,250 / 2,750 at the default targets), every time and share editable. Each checkpoint is a share of the day's target, like the step checkpoints, so changing a target moves every checkpoint with it: a 2,000 ml training day runs 275 / 575 / 850 / 1,425 / 1,725 / 2,000 (to the nearest 25 ml, the last one the target exactly). Settings show each share with what it comes to beside it, updating as you type. Checkpoints saved as ml amounts before this are read as shares of the target they were saved with; if they ran past it (a target lowered without touching them), they're scaled to end at it. Between them the expected amount rises in a straight line from your target wake time; within a margin (150 ml or 5% of the target) you're on track, beyond it ahead or a little behind. That's guidance only: a passed checkpoint is never a miss, beyond the target counts the same as reaching it, and a gap is never to be made up quickly — any suggestion is capped at 500 ml an hour, and past that the page says to spread it out. Quick-adds of 250 / 500 / 750 / 1,000 ml (8 / 16 / 24 / 32 oz in fluid ounces), your own bottles, and custom amounts at any time; tap a drink to change or delete it; any of the last 60 days can be filled in. Electrolytes are logged separately (servings, optional name, sodium and what they were mixed in — that fluid counts toward the day). Week and month show the average a day, days the target was reached, the last 30 days and electrolytes, with days not logged left out. Optional checkpoint reminders (off by default) nudge within 45 minutes after a checkpoint you haven't reached — never later — and respect quiet hours. Stored as `goals.hydration` (null = the defaults; checkpoints as `{ at, pct }`), and per day `manual.water` and `manual.lytes` (one entry per drink, merged one at a time) and `manual.dayType`; everything is kept in millilitres, fluid ounces are only how it's shown. **Any unit:** the amount box on Today and on the Hydration page takes ml, L, fl oz or cups. Pick one, or just type it ("16 oz", "1.5 L", "2 cups"; a unit you type selects itself). The conversion shows underneath as you type, and every drink is stored in ml, so the totals stay in your display unit. Changing a drink and the fluid mixed with electrolytes work the same way. **Other drinks** (Coke Zero and Diet Coke to start, editable under Hydration → Settings → Other drinks): each gets a quick-add button (one 12 fl oz can) and can be picked in the amount form or when changing a drink. The day's bar shows them as a second colour after water, with a legend: how much you drank, how much counted, and estimated caffeine. Each drink counts toward the target at a share you set, 0–100% and never more than water; the default is 100% because diet cola hydrates about as well as water (in Maughan et al., Am J Clin Nutr 2016, urine output after diet cola didn't differ from water's). An entry stores the drink, its name and the amount (`manual.water[id].drink` / `.name`); what counts is worked out from the share, so changing a share never rewrites an entry, and a drink removed from settings keeps its name and counts at 100%. Week and month bars show the drinks' part at the top of each bar, with the total drunk, the days and the estimated caffeine. Caffeine figures are Coca-Cola's US ones per 12 fl oz (Diet Coke 46 mg, Coke Zero 34 mg) and are only an estimate.

**Look and motion.** The site is a green-lit instrument panel (`css/theme.css`, loaded over `css/app.css`). A strong emerald light falls across the field and every panel is a sheet of green glass that catches it, brighter along its top edge. Each panel is labelled like an instrument: a small lit icon tile and a monospaced caption (`js/hud.js` picks the icon from the card's title after each draw). Today's date is the one fully lit panel, with the goals ring beside it and the day's progress along its bottom edge. The stat tiles carry small instruments: rows of dots for calories and protein, a week of pills for steps and sleep, rings for active calories and exercise. Live controls glow white: the page you're on, the selected tab, the main button. The **Log today** button shows what today still needs, with a dot each for food, sleep, weight and supplements, and turns to a check once all are in. Motion lives in `js/motion.js`, around each redraw. Opening a page powers it on once: panels rise into place in reading order, numbers count up, and meters and rings sweep. Changes on the same page animate only what changed, from its old value (a number rolls, a meter or ring grows, the water glass fills). The rail's pill glides to the page you're on, a tick pops, and dialogs and toasts ease in. With reduced motion on, nothing travels: values land and pages fade in.

**Log** (the Log today button, the rail's Log a day, or the + on a phone) is one short sheet for a day. It has a section each for weight, sleep, food, supplements and training, and each section says where it stands as you type: "161.4 lb", "7h 45m", "1,205 kcal · done", "1 of 1", "Worked out". Arrows beside the date step through days, and tapping the date picks one. Food goes through the diary: + Add food opens it for that day, with a switch for "done for the day". Typing calorie and macro totals instead is still there, folded away under "Type totals instead". + Add a workout opens the workout form. Both save what you've typed first. Correcting Apple Health's steps, active calories or exercise minutes is folded away at the bottom, and clearing a whole day is a small link under it. What it saves is unchanged.

**Goals that hang off other goals follow them.** Step and hydration checkpoints are shares of the day's target. The calorie success zone moves with the calorie target, keeping its width, unless you change the zone in the same save (it shifts in the form as you change the target). Weekly goals follow your daily targets (weekly steps are 7 × daily steps, weekly calories your daily target, and so on) until you give one a number of your own. Saving the goals form no longer freezes the weekly rows you didn't touch: before, it stored every row's number, so they stopped following. A weekly goal you haven't given a number of its own is stored as just on or off (`weekly: { steps: { on: true } }`), and old saved rows that still equal what the daily targets give follow again on the next save.

**On a phone** the rail turns into a tab bar along the bottom (Today, Weight, a Log button, Nutrition, More). More raises every page as a sheet, with notifications, settings and the Apple Health status. Dialogs rise from the bottom edge as sheets, with Save always in reach. Inputs are 16px so the phone doesn't zoom in, controls are sized for a thumb, and everything clears the notch and the home indicator. Add it to the home screen (Safari → Share → Add to Home Screen, or Chrome's Install app) and it opens full screen with its own icon. The manifest and icons (`manifest.webmanifest`, `icons/`) are the only files served without signing in, because the phone fetches them without your session. None of them holds any of your data.

**Grooming** (its own page in the rail, with the steps left today beside it) makes skincare, hygiene and grooming as trackable as food and training. Today's routine is a checklist in four collapsible sections — morning before the shower, during it, after it, and before bed — with a tap to tick a step, Skip (with an optional reason), and a + for sunscreen reapplication that logs the time and says when the next one is due. The routine is worked out for each day, so the list starts fresh every morning and past days stay as you left them (the History calendar opens any of the last 60 days to fill in or change). Shampoo, conditioner and retinol follow the weekly schedule; shaving is every 1–3 days (it counts the day you do it once a day has passed, and is due from the third); eyebrows every 14 days; retinol waits until 14 days of consistent basic skincare (12 of 14 days with cleanser, moisturizer and sunscreen all done) unless you start it yourself; teeth whitening is a separate treatment cycle (Crest 3D Whitestrips Professional Effects: 20 daily treatments by default — set it to your box), on the evening list only while a cycle runs. **Only required steps scheduled that day count**: optional, paused, switched-off, not-yet-due, waiting and skipped steps never lower a score, and a day with nothing ticked or skipped is "not logged" and left out of percentages (today only counts what's done). Consistency shows today, this week (from your first day), this month and the last 30 days, each routine section, the steps missed most, and the current and best streak of complete days (a day not logged pauses it; three end it). Edit routine adds, removes, reorders, renames, reschedules, pauses or switches off any step and links it to products; changes apply from that day, so past days keep the schedule they had and removed steps stay in history. Products are grouped into facial skincare, dental, hair, shaving, body and lip care, with brand, purchase date, price, how often each is used (from the routine unless you type it) and replacement dates (toothbrush heads and water-flosser tips every 3 months to start; a Replaced button resets the clock). Appearance photos (front-facing, both profiles, skin close-up, teeth, hair) use the same private photo store and comparison as body photos, as a separate album, with check-in notes for skin texture, under-eye darkness, hair growth, shaving irritation and anything else; your weight around each photo and the Weight page's body-fat estimate appear alongside, read from there rather than stored twice. No photo is ever rated or scored. Stored as: the routine in meta `grooming` (`PUT /api/grooming`; defaults until you change it), each day's ticks in `manual.groom` and notes in `manual.look`, products as items of kind `product` — all in backups, exports and imports.

**Saving the day dialog no longer erases other things logged that day.** Before, Log a day replaced the day's manual entries and kept only the food diary, lifts and workouts — so it dropped that day's tape measurements, body-fat reading and recovery check-in. It now keeps everything it doesn't edit (and grooming), on the page and on the server.

**Your week starts on Monday or Sunday** (Settings → Dashboard defaults → "Your week starts on"; Monday unless you change it). Every "this week" goes by it — weekly totals and the weekly review, the weekly calorie budget, the training plan's week and its streak (each weekday keeps its own plan), the workouts week, the calendars' columns, and the weekly notifications and digest, which arrive on the first day of your week.

**The day ends at 3 AM, not midnight** (Settings → Dashboard defaults → "Your day ends at"; midnight to 5 AM, in this device's time zone). Until then it's still the day before: what you log goes on that day, reminders and goals treat it as that day, and Apple Health's data from after midnight is moved back to it when days are read — workouts that start before 3 AM, steps / active calories / exercise minutes recorded hour by hour, and a weigh-in from then if that day had none. Days are still stored by calendar date (each sync replaces them), with the midnight–6 AM hours kept separately, so nothing is lost or counted twice and changing the setting re-files everything. Totals Apple sends as one number for the whole day (Health Auto Export grouped by day) can't say when the steps happened, with one exception: a sync that arrives before your day-start hour. Everything in that day's total so far happened after midnight, so it's recorded as such and moves to the day before, and is taken off the new day: a walk from 11 PM to 2:30 AM counts once, all on the night it belongs to. Steps between the last sync before 3 AM and 3 AM itself stay on the new day (minutes late at worst, never twice). Grouping by hour is still the exact way. **Ash HQ uses the same day:** today's lists and agenda, journal and meditation dates, time-tracking totals, focus time for habits, insights, Ask Ash's "today" and its daily limit, and due dates set by automations all follow your day-start hour (`dayKey` and `dayMinutes` in `js/hq/recur.js`; `ownerDay` in `server/notify.mjs` for the server, which runs on UTC). The calendar itself keeps real dates and times: an event or a time block at 1 AM sits on its own date, and the now line follows the clock. Once a day has been sent by the hour, a later export grouped by day (a weekly manual export, say) only re-sends its totals: the hourly split already stored stays, so the move isn't undone, and re-sending a day replaces its numbers rather than adding to them, so nothing is counted twice.

**Apple Health completeness.** Each day remembers when Apple last sent it. A past day last sent before it ended (e.g. at 3 PM) is missing its evening: the day panel says so, Settings → Apple Health lists the last week with when each day was last sent and what the last sync contained (metrics, daily or hourly, the raw timestamps), and a notification flags yesterday if it stayed short. The usual cause is a Health Auto Export automation that sends only today; set it to cover yesterday and today. Timestamps sent in UTC are re-read in your time zone (whole-day totals keep their date); any other offset is your phone's own clock and is kept.

**Missing is never zero.** Each goal is *hit*, *missed*, *no data* or (today) *in progress*. A hit is final as soon as it happens. A miss needs proof: a finished day, a complete food log, or a value that can't come back into range. Averages skip days without data and need at least 3 real observations. Adherence needs 10 judged goal-days. A goal date needs 14 weigh-ins over 3+ weeks and a real downward trend. Otherwise the page says "Not enough data yet".

## Food lookup

Search looks in your saved foods first, then (most trusted first):

| Source | Shown as | Cost / limits |
|---|---|---|
| USDA FoodData Central — Branded (the manufacturer's label data) | **Verified** | Free. Without a key it uses USDA's shared demo key (a few searches an hour); a free personal key allows ~1,000/hour |
| FatSecret (optional) — brand and chain-restaurant foods | **Database** | Free Basic plan, 5,000 calls/day with attribution; needs the server's IP on the key's allow-list |
| USDA generic foods (Foundation, SR Legacy, FNDDS) | **Database** | as above |
| Open Food Facts — community-entered packaged foods | **Database** ("check against your label") | Free, no key; the server stays under 10 searches/minute |
| Claude — only when you tap "Estimate with AI" | **Estimated**, with confidence, range and basis | About a cent or two per estimate on your Anthropic account; cached |

Every result opens editable before anything is saved. Searches are cached for two weeks and any food you log is kept in My foods, so repeat foods need no lookup. Keys are set in **Settings → Food lookup** (stored in the database, never shown in full) or as the optional variables `USDA_API_KEY`, `FATSECRET_CLIENT_ID`, `FATSECRET_CLIENT_SECRET`, `ANTHROPIC_API_KEY`. The model for AI estimates is chosen in the same place; the default has refusal fallbacks enabled, so a declined request is retried on Anthropic's default fallback model.

## Achievements

One engine (`js/achievements.js`) computes every badge from the same trusted, resolved days the charts read, so Today, the trophy room, the sidebar and rewards always agree. Unlocks are recalculated from data each time; the unlock date is the day the data first crossed the threshold, and a badge your history had already earned before tracking began says so instead of showing an invented date. The only thing stored is which unlocks you've already been shown.

Nothing rewards eating less: Nutrition Consistency counts complete food days *inside* your calorie range with protein hit; there are no low-calorie badges or streaks, and the weekly budget never suggests eating below your range to make up for a higher day. Apple Health's food and sleep can't reach any achievement because they never reach the day at all.

The catalog is data. New families that use an existing measurement (goal days, goal streaks, workouts of a type, summed fields like steps, progressive-overload increases, strength sessions) need no new code.

## Backups & rollback

Your log is backed up on its own — every 3 hours by default (changeable in **Settings → Backups & rollback**), every time the server starts (so before every update touches anything), and before anything that replaces data (erase, import, sorting older entries, a rollback). Unchanged data is never stored twice. Each backup can be rolled back to or downloaded, and rolling back first backs up the present, so it can be undone. Kept: everything from the last 2 days, the newest of each day for 30 days, one a week for 6 months, plus up to 30 you make yourself.

Backups hold your days, diary, lifts, saved foods, meals, rewards, goals, plan and achievement settings — not your password, upload tokens or lookup keys, so a rollback can never lock you out.

Each browser you use also keeps a recovery copy of your log. If the site ever comes back empty, every page offers to put back the server's latest backup or that copy.

### A copy in Google Sheets

Those backups live in the same database as your log, so for a copy that survives anything happening to the server, **Settings → Backups & rollback → Set up the Google Sheet copy** gives you a script to paste into a Google Sheet's Extensions → Apps Script (steps are on the page). Every night around 3am the sheet fetches your log through a read-only backup link and fills in readable tabs — **Days, Food diary, Lifts, Workouts, My foods, Meals, Settings** — plus the full backup of each of the last 7 days in hidden tabs. A failed night changes nothing, and the site never sends an empty log, so a good copy is never replaced by nothing. The site shows when the sheet last copied, and warns if it's been more than two days.

To put everything back: in the sheet, **Ash Health → Restore a backup to the website…**, pick the day, type the site's password. It works even on a brand-new, empty site (the password is the key, and the sheet's link is re-registered so its nightly copies carry on), and the site backs up what it has first, so a restore can be undone.

`npm test` includes a check that restarting the server on the same storage — which is what an update does — leaves every day, food, meal, reward and setting exactly as it was.

## Progress photos

Photos are shrunk to 1600 px and re-encoded in the browser, then the server checks each is a JPEG and strips every metadata segment (EXIF, including any GPS location, XMP, comments) before storing it in the database's `photos` table (or beside the data file locally). An image is only ever sent to a signed-in browser, with `Cache-Control: no-store`; there's no public link, and backup links can't reach photos. They're deliberately left out of the automatic snapshots, the Google Sheet copy and JSON exports (they'd make each one many megabytes) — so on Railway they're as durable as the Postgres database itself, and the way to keep a copy elsewhere is to save them one by one. They aren't encrypted separately from the rest of the database.

## Notifications

One service (`server/notify.mjs`) handles every notification; features and the rules in `server/notify-rules.mjs` report through `emit({ type, category, priority, key, fp, … })`. It dedupes (same key + same content = nothing new), applies cooldowns and minimum gaps, keeps one live notification per key, holds digest topics and anything past your daily limit for a daily/weekly digest, skips reminders in quiet hours, and removes reminders that no longer apply (log a meal and "log your meals" disappears). Rules run every five minutes and shortly after anything is logged, in your time zone (sent by your browser). On first run, anything already true (old PRs, milestones passed long ago) is recorded silently.

The bell in the sidebar opens the history; **Settings → Notifications** sets each topic to right away / daily digest / weekly digest / off, the optional reminders (meals, weigh-in, planned workout or rest day, bedtime — all off by default), quiet hours, digest time and daily limit. **Browser push** (Web Push: RFC 8291 encryption + RFC 8292 VAPID, checked against the RFC's worked example in tests) shows notifications while the site is closed, as long as the browser is running and you allowed it; on iPhone only for a home-screen web app. **Email isn't available** — there's no email service on the server.

## Deploy to Railway

1. **New Project → Deploy from GitHub repo →** `ashhealthtracker`. Railway reads `railway.json`: it runs `npm start` and health-checks `/healthz`.
2. **+ New → Database → PostgreSQL** in the same project. **Required:** Railway erases a service's own disk on every deploy, so without a database every update wipes your log. (A Railway volume works too; the server stores its file there automatically.)
3. In the web service's **Variables**, add just two:
   - `DATABASE_URL` = `${{Postgres.DATABASE_URL}}`
   - `APP_PASSWORD`: the password for your first sign-in
4. **Settings → Networking → Generate Domain.** Open it and sign in.
5. In the site's **Settings**: create an Apple Health upload token and copy the upload URL into your iPhone app. If you like, change the password there too; after that, `APP_PASSWORD` no longer signs in.

Optional: `USDA_API_KEY`, `ANTHROPIC_API_KEY`, `FATSECRET_CLIENT_ID` / `FATSECRET_CLIENT_SECRET` — or paste the same keys in **Settings → Food lookup**.

Nothing else needs Railway after that. The session-signing secret is generated and kept in the database. You can still set `SESSION_SECRET` or `INGEST_TOKEN` as variables if you prefer. On Railway, the site refuses to serve until a password exists. The server creates its tables on first start.

**Data disappearing after updates?** Your data is on Railway's temporary disk: the server log says so at start, and every page shows a red warning. Export from **Settings → Your data**, do step 2 and the `DATABASE_URL` variable above, then import the file.

**Locked out?** Add the variable `PASSWORD_RESET` = `1` and redeploy. The password set in Settings is cleared and `APP_PASSWORD` works again. Remove the variable afterwards.

## Layout

```
server.mjs        entry point: reads Railway's variables, picks Postgres or a local file
server/app.mjs    HTTP routes: login, the page's JSON API, /api/ingest, static files
server/apple.mjs  Apple Health payloads (Health Auto Export or plain JSON) → day fields
server/food.mjs   food lookup: USDA, FatSecret, Open Food Facts → ranked candidates, cached
server/ai.mjs     AI nutrition estimates (Claude), labelled as estimates
server/storage.mjs where the log lives, and whether it survives an update
server/backup.mjs  automatic backups, rollback, retention
server/sheet.mjs   your log as readable tables for the Google Sheet copy
server/notify.mjs  notifications: dedupe, cooldowns, digests, quiet hours, push
server/notify-rules.mjs  the rules that watch your data
server/webpush.mjs Web Push encryption and VAPID, no third-party code
js/energy.js      adaptive TDEE, weight trend, plateaus, calorie advice
js/energyview.js  the Weight page's Metabolism & energy balance card
js/liftstats.js   strength analysis: muscle groups, e1RM trends, double progression, index, weekly volume
js/strengthview.js the Fitness page's strength preservation, overload and volume cards
js/readiness.js   recovery & readiness: signals against your own baseline, never one reading
js/readinessview.js the Today recovery card, check-in, and the Fitness recovery section
js/recipes.js     recipes and batches, per 100 g from the cooked weight, portions, grocery lists, the two examples
js/recipeview.js  the portion calculator, recipe library, recipe editor and grocery list
js/forecast.js    the forecast: a dynamic fat/lean energy-balance model (after Hall 2008/2011), many runs for ranges
js/forecastview.js the On track? page
js/bodycomp.js    body fat from every reading with its error, fat / fat-free mass, tape changes vs noise, timelines
js/bodyview.js    the Weight page's body composition, measurements and progress photo cards and forms
server/photos.mjs progress photo checks and metadata stripping
js/profile.js     about you: resting energy and body-fat formulas
server/db.mjs     Postgres storage (days, meta, items, snapshots), or a JSON file without a DATABASE_URL
server/auth.mjs   password hashing, signed session cookies, upload tokens, login rate limit
index.html        shell: rail, log dialog, food sheet, panel dialog, tooltip
css/app.css       design tokens shared with Specular + every component
js/sources.js     which source each number may come from; the doors into each bucket
js/nutrition.js   the diary's arithmetic: parsing, serving scaling, day totals, the week's calories
js/library.js     saved foods, meals and rewards
js/training.js    training plan weeks and lifting volume / new bests
js/achievements.js the achievement engine: catalog, progress, unlock dates, next-unlock ranking
js/badges.js      badge artwork (SVG), one theme per family, detail by tier
js/metrics.js     pure calculations: goals, score, streaks, averages, weight progress
js/store.js       the page's API client, import checks, sample data
js/charts.js      SVG builders: rings, weight line, trend chart, sleep timeline, pacing, sparklines
js/views.js       one function per panel, and the pages built from them
js/diary.js       the Nutrition page's food panels
js/foodsheet.js   the add-food sheet: search, suggestions, editing, custom foods, meals
js/trophies.js    Next unlock, trophy room, badge details, rewards, the unlock moment
js/strength.js    the Strength card and the lift log (any day; moving or repeating a session)
js/supplements.js the supplement list, daily check-offs and the Supplements goal
js/recovery.js    this browser's recovery copy of your log
js/notifyview.js  the Notifications page and Settings → Notifications
js/sheetscript.js the Google Sheet's Apps Script (nightly copy, restore menu)
js/app.js         routing, measured chart mounting, tooltip, dialogs, settings
test/             node --test suites. On Postgres, one file at a time (they share the database):
                  TEST_DATABASE_URL=postgres://… node --test --test-concurrency=1 test/*.test.js
```


## Security (Sprint 06)

Sign-in uses sessions kept on the server, with optional authenticator two-step sign-in (with recovery codes) and passkeys. Devices & sessions can sign out any device. Sensitive actions ask you to confirm it's you. Records can be encrypted at rest (you switch it on); tokens and API keys always are. Backups carry checksums and can be verified by a test restore. See `docs/SECURITY_AUDIT.md`, `docs/THREAT_MODEL.md`, `docs/DATA_ENCRYPTION.md` and `docs/RECOVERY_GUIDE.md`. This is a self-review with tests, not an independent audit.
