/* ──────────────────────────────────────────────────────────────────────────
   Optional starting templates (Setup Center). Each is a plain description of
   what it adds: records (saved with source "template") and, for a few,
   settings. Nothing personal is assumed: no amounts, no names, no targets
   beyond what the template's title says, and everything is editable or
   deletable afterwards.

   Applying one only ever adds. Time blocks already there stay; categories
   already there stay; a record with the same title isn't added twice.
   Pure: build(today, hq, lib) → { records: [{ kind, rec }], hq?: next hq,
   skipped: [titles already there] }.
   ────────────────────────────────────────────────────────────────────────── */
import { addDays, weekdayOf, parseKey, addMonths } from "./recur.js";

const nextWeekday = (today, wd) => addDays(today, (wd - weekdayOf(today) + 7) % 7);
const nextMonthStart = (today) => (today.endsWith("-01") ? today : addMonths(`${today.slice(0, 7)}-01`, 1, 1));
const nextQuarterStart = (today) => {
  const d = parseKey(today);
  const q = Math.floor(d.getMonth() / 3) * 3;
  const start = `${d.getFullYear()}-${String(q + 1).padStart(2, "0")}-01`;
  return start === today ? today : addMonths(start, 3, 1);
};
const chore = (title, area, every, minutes) => ({ kind: "chore", rec: { title, area, recur: { freq: "every", interval: every, after: true }, minutes } });
/** First due dates spread out (every `step` days, cycling over `spread`), so a new routine never lands all at once. */
const stagger = (today, list, step, spread) => list.map((r, i) => ({ ...r, rec: { ...r.rec, startOn: addDays(today, Math.min(r.rec.recur.interval - 1, (i * step) % spread)) } }));
const sub = (...titles) => titles.map((title) => ({ title, done: false }));
const items = (...texts) => texts.map((text) => ({ text, done: false }));
const WEEKDAYS = [1, 2, 3, 4, 5];

export const TEMPLATES = {
  workday: {
    name: "Workday", dept: "time",
    blurb: "A weekday shape: a protected deep-work morning, a real lunch, and ten minutes to plan tomorrow.",
    blocks: [
      { days: WEEKDAYS, start: "08:30", end: "11:00", label: "Deep work", kind: "focus" },
      { days: WEEKDAYS, start: "12:30", end: "13:15", label: "Lunch", kind: "break" },
      { days: WEEKDAYS, start: "16:45", end: "17:00", label: "Plan tomorrow", kind: "work" },
    ],
  },
  weekend: {
    name: "Weekend", dept: "time",
    blurb: "Saturday errands kept to one window, evenings protected, and a short Sunday look at the week ahead.",
    blocks: [
      { days: [6], start: "10:00", end: "12:00", label: "Home & errands", kind: "personal" },
      { days: [0, 6], start: "18:00", end: "22:00", label: "Protected personal time", kind: "protected" },
      { days: [0], start: "17:00", end: "17:30", label: "Plan the week", kind: "work" },
    ],
  },
  focus: {
    name: "Focus blocks", dept: "time",
    blurb: "Two long focus blocks on Tuesdays and Thursdays, and a short one every weekday morning.",
    blocks: [
      { days: WEEKDAYS, start: "09:00", end: "10:00", label: "Focus", kind: "focus" },
      { days: [2, 4], start: "14:00", end: "16:00", label: "Long focus", kind: "focus" },
    ],
  },
  "weekly-review": {
    name: "Weekly review", dept: "goals",
    blurb: "A repeating Sunday task with the steps of a weekly review (the Weekly review page does the looking back).",
    records: (today) => [{ kind: "task", rec: { title: "Weekly review", due: nextWeekday(today, 0), recur: { freq: "weekly", interval: 1, days: [0] }, estimateMin: 30, category: "Planning",
      subtasks: sub("Look back at the week", "Clear the inbox", "Check goals and habits", "Choose next week's priorities", "Check the calendar for the week ahead"), notes: "Open Overview → Weekly review for the week's facts." } }],
  },
  morning: {
    name: "Morning routine", dept: "goals",
    blurb: "A resettable morning checklist. Change the steps to your own.",
    records: () => [{ kind: "checklist", rec: { title: "Morning routine", items: items("Glass of water", "Get some daylight", "Look at today's plan and priorities", "Morning journal") } }],
  },
  evening: {
    name: "Evening routine", dept: "goals",
    blurb: "A resettable evening checklist to close the day.",
    records: () => [{ kind: "checklist", rec: { title: "Evening routine", items: items("Ten-minute tidy", "Pick tomorrow's top priorities", "Evening journal", "Screens away") } }],
  },
  cleaning: {
    name: "Apartment cleaning", dept: "lifestyle",
    blurb: "A rolling cleaning routine. Each task comes round again a set number of days after you do it, so a busy week never piles up.",
    records: (today) => stagger(today, [
      chore("Wipe down kitchen counters", "Kitchen", 2, 10), chore("Take out trash and recycling", "Kitchen", 4, 5),
      chore("Clean the bathroom", "Bathroom", 7, 30), chore("Vacuum floors", "Floors", 7, 25), chore("Laundry", "Laundry", 7, 20),
      chore("Change bed sheets", "Bedroom", 14, 15), chore("Dust surfaces", "Living room", 14, 15), chore("Mop floors", "Floors", 14, 20),
      chore("Clean out the fridge", "Kitchen", 30, 20),
    ], 1, 7),
  },
  maintenance: {
    name: "Household maintenance", dept: "lifestyle",
    blurb: "The jobs that are easy to forget, each due again a set time after you last did it.",
    records: (today) => stagger(today, [
      chore("Clean the dishwasher filter", "Kitchen", 30, 10), chore("Descale the kettle or coffee maker", "Kitchen", 60, 15),
      chore("Replace the air or HVAC filter", "General", 90, 10), chore("Clean the range hood filter", "Kitchen", 90, 15),
      chore("Test smoke and CO alarms", "General", 180, 10), chore("Clean the dryer vent", "Laundry", 365, 30), chore("Check the fire extinguisher", "General", 365, 5),
    ], 7, 28),
  },
  travel: {
    name: "Travel", dept: "lifestyle",
    blurb: "A packing template and a before-you-leave checklist. Trips can copy the packing list in one tap.",
    records: () => [
      { kind: "checklist", rec: { title: "Packing essentials", template: true, items: items("Passport or ID", "Wallet and cards", "Phone and charger", "Travel adapter", "Medications", "Toiletries", "Clothes for each day", "Sleepwear", "Headphones", "Reservations and tickets") } },
      { kind: "checklist", rec: { title: "Before leaving", template: true, items: items("Check in and confirm reservations", "Pause deliveries", "Take out the trash", "Water the plants", "Set an out-of-office", "Charge devices", "Lock up") } },
    ],
  },
  "finance-categories": {
    name: "Detailed spending categories", dept: "wealth",
    blurb: "Adds more specific categories next to yours (none are removed), so imports can be sorted more finely.",
    spend: ["Rent or mortgage", "Electricity and gas", "Internet and phone", "Fuel", "Public transport", "Coffee", "Gym and sport", "Pets", "Charity", "Home maintenance", "Professional services"],
  },
  "finance-review": {
    name: "Monthly money review", dept: "wealth",
    blurb: "A repeating task on the 1st with the steps of a monthly review. It only reminds you; nothing is paid or moved.",
    records: (today) => [{ kind: "task", rec: { title: "Monthly money review", due: nextMonthStart(today), recur: { freq: "monthly", interval: 1, day: 1 }, estimateMin: 45, category: "Finance",
      subtasks: sub("Record account balances", "Import last month's statements", "Sort new transactions", "Look over bills and subscriptions", "Compare spending with the budget", "Check savings goals") } }],
  },
  reading: {
    name: "Reading and learning", dept: "mind",
    blurb: "A daily reading habit counted from your reading log, and a weekly spaced-review session for your notes.",
    records: (today) => [
      { kind: "habit", rec: { title: "Read", area: "mind", kind: "duration", target: 20, unit: "min", freq: "daily", link: "reading", start: today } },
      { kind: "task", rec: { title: "Review learning notes", due: nextWeekday(today, 6), recur: { freq: "weekly", interval: 1, days: [6] }, estimateMin: 20, category: "Learning", notes: "Mind → Learning → Review shows what's due." } },
    ],
  },
  "goal-planning": {
    name: "Quarterly goal planning", dept: "goals",
    blurb: "A repeating task at the start of each quarter to look back and set what's next.",
    records: (today) => [{ kind: "task", rec: { title: "Quarterly goal planning", due: nextQuarterStart(today), recur: { freq: "monthly", interval: 3, day: 1 }, estimateMin: 60, category: "Planning",
      subtasks: sub("Review last quarter's goals", "Write reflections on finished ones", "Choose one to three priorities", "Add milestones", "Link habits and numbers", "Set a review date") } }],
  },
};

const norm = (s) => String(s || "").trim().toLowerCase();
const sameBlock = (a, b) => a.start === b.start && a.end === b.end && norm(a.label) === norm(b.label) && [...a.days].sort().join() === [...b.days].sort().join();

/** What applying template `id` would add, given today, the HQ settings and your library. Adds only. */
export function buildTemplate(id, today, hq, lib = {}) {
  const t = TEMPLATES[id];
  if (!t) return null;
  const out = { records: [], hq: null, skipped: [] };
  for (const r of t.records?.(today) || []) {
    const have = (lib[`${r.kind}s`] || []).some((x) => !x.archived && norm(x.title) === norm(r.rec.title));
    if (have) out.skipped.push(r.rec.title);
    else out.records.push({ kind: r.kind, rec: { ...r.rec, source: "template" } });
  }
  if (t.blocks) {
    const cur = hq?.time?.blocks || [];
    const add = t.blocks.filter((b) => !cur.some((c) => sameBlock(c, b)));
    for (const b of t.blocks) if (!add.includes(b)) out.skipped.push(b.label);
    if (add.length) out.hq = { ...hq, time: { ...hq.time, blocks: [...cur, ...add] } };
  }
  if (t.spend) {
    const cur = hq?.wealth?.spend || [];
    const add = t.spend.filter((c) => !cur.some((x) => norm(x) === norm(c)));
    if (add.length) out.hq = { ...(out.hq || hq), wealth: { ...hq.wealth, spend: [...cur, ...add] } };
    out.skipped.push(...t.spend.filter((c) => !add.includes(c)));
  }
  return out;
}

/** A template's contents in words, for the preview. */
export function templateLines(id, today) {
  const t = TEMPLATES[id];
  if (!t) return [];
  const lines = [];
  const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  for (const b of t.blocks || []) lines.push(`Time block: ${b.label}, ${b.start}–${b.end} (${b.days.length === 5 && !b.days.includes(0) && !b.days.includes(6) ? "weekdays" : b.days.map((d) => WD[d]).join(", ")})`);
  for (const r of t.records?.(today) || []) {
    const what = { task: "Repeating task", chore: "Home task", checklist: r.rec.template ? "Checklist template" : "Checklist", habit: "Habit" }[r.kind] || r.kind;
    const extra = r.kind === "chore" ? ` (again ${r.rec.recur.interval} day${r.rec.recur.interval === 1 ? "" : "s"} after it's done)` : r.kind === "habit" ? ` (${r.rec.target} ${r.rec.unit} a day, from your reading log)` : r.kind === "checklist" ? ` (${r.rec.items.length} items)` : r.rec.subtasks ? ` (${r.rec.subtasks.length} steps)` : "";
    lines.push(`${what}: ${r.rec.title}${extra}`);
  }
  if (t.spend) lines.push(`Spending categories: ${t.spend.join(", ")}`);
  return lines;
}
