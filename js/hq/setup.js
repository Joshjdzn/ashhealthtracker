/* ──────────────────────────────────────────────────────────────────────────
   Setup Center logic: the setup steps for each department, where each
   stands, and the contextual suggestions that appear on a page when
   something you did makes one useful. Pure, so it's tested in Node.

   A step is done when your data shows it (an account exists, Apple Health
   has synced…) or when you confirmed it (hq.setup.done[id], a date). A
   skipped step is never counted as missing. Nothing here invents a value:
   forms are prefilled only with what's already saved.

   Suggestions appear one at a time, on the page they're about, only while
   they're true, and never again once you say so ("Not now" waits three
   weeks; "Don't suggest this" is for good).
   ────────────────────────────────────────────────────────────────────────── */
import { daysBetween, addDays } from "./recur.js";

export const SETUP_GROUPS = [
  ["basics", "Basics", "hq"], ["health", "Health", "health"], ["time", "Time", "time"], ["mind", "Mind", "mind"],
  ["wealth", "Wealth", "wealth"], ["lifestyle", "Lifestyle", "lifestyle"], ["goals", "Goals", "goals"],
];

const lib = (st, kind) => (st?.library?.[`${kind}s`] || []).filter((r) => !r.archived && !String(r.id || "").startsWith("demo_"));

/**
 * The steps. how: "confirm" (look, then mark done), "form" (a small form here),
 * "link" (a page elsewhere), "new" (add a record). auto(ctx) → true when the data shows it's done.
 */
export const STEPS = [
  { id: "basics-name", group: "basics", title: "Your name", why: "Optional. Used only in the overview's greeting.", how: "form", form: "name", auto: (c) => !!c.hq.profile.name },
  { id: "basics-depts", group: "basics", title: "Choose your departments", why: "Switch off what you won't use; it leaves the navigation, search and notifications. Nothing is deleted.", how: "link", href: "#/settings", jump: "sec-hq" },
  { id: "basics-notify", group: "basics", title: "Notifications", why: "Pick which reminders and digests you want, and turn them on for this device.", how: "link", href: "#/notifications", auto: (c) => c.pushOn === true },
  { id: "basics-offsite", group: "basics", title: "A copy away from this server", why: "The Google Sheet copy refreshes every night and can put everything back if this site is ever lost.", how: "link", href: "#/settings", jump: "sec-backups", auto: (c) => (c.settings?.backupLinks?.length || 0) > 0 },

  { id: "health-targets", group: "health", title: "Your Health targets", why: "Calories, protein, steps and your weight goal drive the Health charts and the day's score.", how: "link", href: "#/settings", jump: "sec-goals" },
  { id: "health-apple", group: "health", title: "Connect Apple Health", why: "Steps, workouts, sleep and weigh-ins arrive by themselves, so there's less to type.", how: "link", href: "#/settings", jump: "sec-apple", auto: (c) => !!c.st.lastSync },
  { id: "health-water", group: "health", title: "Hydration and steps", why: "Your water target and step plan (they can differ by weekday).", how: "link", href: "#/hydration" },

  { id: "time-hours", group: "time", title: "Your working hours", why: "Planning, free-time gaps and the work/personal balance use these.", how: "form", form: "hours" },
  { id: "time-blocks", group: "time", title: "Protect time with blocks", why: "A weekly shape for focus, breaks and personal time. It's a template, not a schedule.", how: "link", href: "#/planning", auto: (c) => c.hq.time.blocks.length > 0, templates: ["workday", "weekend", "focus"] },
  { id: "time-focus", group: "time", title: "A daily focus target", why: "Optional. The time log compares recorded focus with it.", how: "form", form: "focus", auto: (c) => c.hq.time.focusGoalMin > 0 },
  { id: "time-duties", group: "time", title: "Recurring duties", why: "Things you do on a rhythm become repeating tasks, so you never have to remember them.", how: "new", kind: "task", preset: { recur: { freq: "weekly", interval: 1 } }, auto: (c) => lib(c.st, "task").some((t) => t.recur), templates: ["weekly-review"] },
  { id: "time-calendar", group: "time", title: "Calendar", why: "Choose what the calendar shows, and bring in other calendars: a live, read-only subscription (Calendars on the calendar page) or a one-time .ics file. The Automation Center shows whether each one is refreshing.", how: "link", href: "#/calendar" },
  { id: "time-categories", group: "time", title: "Time categories", why: "How recorded time is grouped: work, growth, health and personal.", how: "link", href: "#/tracking" },

  { id: "mind-reading", group: "mind", title: "Reading target", why: "Minutes a day, and the books you're reading.", how: "link", href: "#/reading" },
  { id: "mind-meditation", group: "mind", title: "A meditation goal", why: "Optional: minutes a week. The Mind dashboard shows it next to what you did.", how: "form", form: "meditation", auto: (c) => c.hq.mind.meditationGoalMin > 0 },
  { id: "mind-questions", group: "mind", title: "Reflection questions", why: "The morning and evening journal questions. Change them any time; old entries keep theirs.", how: "link", href: "#/journal" },
  { id: "mind-learning", group: "mind", title: "What you're learning", why: "Topics, courses and skills, with notes and spaced review.", how: "new", kind: "topic", auto: (c) => lib(c.st, "topic").length > 0, templates: ["reading"] },

  { id: "wealth-currency", group: "wealth", title: "Your main currency", why: "Totals are shown in it. Other currencies are converted only with a rate you enter.", how: "form", form: "currency" },
  { id: "wealth-accounts", group: "wealth", title: "Your accounts", why: "Checking, savings, cards, investments, loans, with a balance as of today. No bank login is ever asked for.", how: "new", kind: "account", auto: (c) => lib(c.st, "account").length > 0 },
  { id: "wealth-categories", group: "wealth", title: "Income and spending categories", why: "How transactions are sorted. Yours to rename, add or remove.", how: "form", form: "categories", templates: ["finance-categories"] },
  { id: "wealth-import", group: "wealth", title: "Bring in transactions", why: "Export a CSV from your bank or card and import it; mappings are remembered per bank.", how: "act", act: "csv-open", auto: (c) => lib(c.st, "txn").some((t) => t.importId) },
  { id: "wealth-goals", group: "wealth", title: "Savings and debt goals", why: "An emergency reserve, a purchase, a debt to clear.", how: "new", kind: "fgoal", preset: { status: "active", kind: "savings" }, auto: (c) => lib(c.st, "fgoal").length > 0, templates: ["finance-review"] },

  { id: "life-areas", group: "lifestyle", title: "Areas of your home", why: "Rooms or zones that home tasks and appliances belong to.", how: "form", form: "areas" },
  { id: "life-duties", group: "lifestyle", title: "Recurring home tasks", why: "Each comes round again after you do it, so nothing piles up.", how: "new", kind: "chore", preset: { recur: { freq: "every", interval: 7, after: true } }, auto: (c) => lib(c.st, "chore").length > 0, templates: ["cleaning"] },
  { id: "life-maintenance", group: "lifestyle", title: "Appliances and maintenance", why: "Warranties, service history and maintenance intervals.", how: "new", kind: "asset", auto: (c) => lib(c.st, "asset").length > 0, templates: ["maintenance"] },
  { id: "life-supplies", group: "lifestyle", title: "Household supplies", why: "What runs out, so the shopping list writes itself.", how: "new", kind: "supply", auto: (c) => lib(c.st, "supply").length > 0, templates: ["travel"] },

  { id: "goals-objectives", group: "goals", title: "Your priorities and objectives", why: "A few goals, for this quarter or this year, measured automatically where possible.", how: "new", kind: "goal", preset: { status: "active", horizon: "quarter" }, auto: (c) => lib(c.st, "goal").length > 0, templates: ["goal-planning"] },
  { id: "goals-milestones", group: "goals", title: "Milestones", why: "The steps on the way to a goal.", how: "link", href: "#/goals", auto: (c) => lib(c.st, "goal").some((g) => g.milestones?.length) },
  { id: "goals-habits", group: "goals", title: "Habits", why: "Counted from data you already record where possible (reading, workouts, water, journal).", how: "new", kind: "habit", auto: (c) => lib(c.st, "habit").length > 0, templates: ["morning", "evening"] },
];

/** What a step needs to know: the state, HQ settings, server settings and this device's push status. */
export const setupCtx = (ctx, hq) => ({ st: ctx.state, hq, settings: ctx.settings, pushOn: ctx.ui?.pushHere === "on" });

/** Where a step stands: "done" (by your data, or you confirmed it), "skipped", or "todo". */
export function stepState(step, c) {
  if (step.auto?.(c)) return { state: "done", by: "data" };
  if (c.hq.setup.done[step.id]) return { state: "done", by: "you", on: c.hq.setup.done[step.id] };
  if (c.hq.setup.skipped[step.id]) return { state: "skipped", on: c.hq.setup.skipped[step.id] };
  return { state: "todo" };
}

/** Progress for each group and overall: skipped steps count neither way. Groups for switched-off departments are left out. */
export function setupProgress(c) {
  const groups = SETUP_GROUPS.filter(([g]) => g === "basics" || g === "health" || c.hq.departments[g] !== false).map(([id, name, accent]) => {
    const steps = STEPS.filter((s) => s.group === id).map((s) => ({ ...s, ...stepState(s, c) }));
    const counted = steps.filter((s) => s.state !== "skipped");
    return { id, name, accent, steps, done: counted.filter((s) => s.state === "done").length, total: counted.length };
  });
  const done = groups.reduce((n, g) => n + g.done, 0), total = groups.reduce((n, g) => n + g.total, 0);
  return { groups, done, total, next: groups.flatMap((g) => g.steps).find((s) => s.state === "todo") || null };
}

/* ── contextual suggestions ────────────────────────────────────────────── */

const norm = (s) => String(s || "").trim().toLowerCase().replace(/\s+/g, " ");
const hintOff = (hq, id, today) => { const h = hq.setup.hints[id]; return h === "never" || (h && h > today); };

/** How often something was added, from the gaps between its dates: a rule to suggest, or null. */
export function cadenceOf(dates) {
  const ds = [...dates].sort();
  if (ds.length < 3) return null;
  const gaps = ds.slice(1).map((d, i) => daysBetween(ds[i], d)).sort((a, b) => a - b);
  const mid = gaps[Math.floor(gaps.length / 2)];
  if (mid <= 0) return null;
  if (mid <= 2) return { freq: "daily", interval: 1 };
  if (mid >= 5 && mid <= 9) return { freq: "weekly", interval: 1 };
  if (mid >= 12 && mid <= 16) return { freq: "weekly", interval: 2 };
  if (mid >= 26 && mid <= 35) return { freq: "monthly", interval: 1 };
  return { freq: "every", interval: mid, after: true };
}

/** Tasks you keep adding by hand: the same title three or more times in 90 days, none of them repeating. */
export function repeatedTasks(tasks, today) {
  const by = new Map();
  for (const t of tasks || []) {
    if (t.archived || String(t.id || "").startsWith("demo_")) continue;
    const k = norm(t.title);
    if (!k) continue;
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(t);
  }
  const out = [];
  for (const [k, ts] of by) {
    if (ts.some((t) => t.recur)) continue;
    const recent = ts.filter((t) => t.createdAt && daysBetween(t.createdAt.slice(0, 10), today) <= 90);
    if (recent.length < 3) continue;
    out.push({ key: k, title: ts.at(-1).title, n: recent.length, latest: ts.at(-1), rule: cadenceOf(recent.map((t) => t.createdAt.slice(0, 10))) });
  }
  return out.sort((a, b) => b.n - a.n);
}

/** A goal whose title says what it measures, but which isn't linked to that number yet. */
const GOAL_LINKS = [
  [/\b(read|reading)\b.*\bbooks?\b|\bbooks?\b/i, "books-done", "the books you finish"],
  [/\bread(ing)?\b/i, "reading-total", "your reading log"],
  [/\b(weigh|weight|lbs?|kg|pounds)\b/i, "weight", "your weight log"],
  [/\b(debt|loan|credit card|pay ?off)\b/i, "debt", "your card and loan balances"],
  [/\bnet worth\b/i, "networth", "your account balances"],
  [/\b(save|saving|savings|emergency fund)\b/i, "savings", "your savings goal"],
  [/\b(focus|deep work)\b/i, "focus-week", "your time log"],
];
export function goalLinkFor(goal) {
  if (!goal || goal.measure === "linked" || goal.status !== "active") return null;
  const hit = GOAL_LINKS.find(([re]) => re.test(`${goal.title} ${goal.description || ""}`));
  return hit ? { link: hit[1], from: hit[2] } : null;
}

// (Accounts has its own "What's missing" card, so the import tip isn't repeated there)
const PAGE_HINTS = { planning: ["hours"], time: ["hours"], calendar: ["hours"], transactions: ["import"], wealth: ["import"], tasks: ["repeat"], goals: ["link"] };

/**
 * The one suggestion worth showing on `page` right now, or null.
 * { id, text, actions: [{ label, act, data } | { label, href }] }
 */
export function suggestionFor(page, c, today) {
  const hq = c.hq;
  if (c.st?.demo) return null; // samples don't get suggestions: there's nothing of yours to suggest from
  for (const kind of PAGE_HINTS[page] || []) {
    if (kind === "hours") {
      const id = "hours";
      const def = hq.time.workStart === "09:00" && hq.time.workEnd === "17:30";
      if (!def || hq.setup.done["time-hours"] || hq.setup.skipped["time-hours"] || hintOff(hq, id, today)) continue;
      return { id, text: `Planning assumes working hours of ${hq.display?.clock === "24" ? "09:00 to 17:30" : "9 AM to 5:30 PM"}, Monday to Friday, which is just the default. Set your own so free time and gaps fit your day.`, actions: [{ label: "Set my hours", href: "#/setup?g=time" }] };
    }
    if (kind === "import") {
      const txns = lib(c.st, "txn");
      const acct = lib(c.st, "account").filter((a) => !txns.some((t) => t.accountId === a.id || t.toAccountId === a.id)).sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""))[0];
      if (!acct) continue;
      const id = `import:${acct.id}`;
      if (hintOff(hq, id, today)) continue;
      return { id, text: `${acct.name} has no transactions yet. Most banks let you download a CSV of recent activity; importing it fills in spending and income, and the column mapping is remembered.`, actions: [{ label: "Import a CSV", act: "csv-open" }] };
    }
    if (kind === "repeat") {
      const r = repeatedTasks(lib(c.st, "task"), today).find((x) => !hintOff(hq, `repeat:${x.key.slice(0, 60)}`, today));
      if (!r) continue;
      return { id: `repeat:${r.key.slice(0, 60)}`, text: `You've added “${r.title}” ${r.n} times lately. Make it a repeating task instead, so it comes back by itself?`, actions: [{ label: "Make it repeat", act: "hint-repeat", data: { id: r.latest.id, rule: JSON.stringify(r.rule || { freq: "weekly", interval: 1 }) } }] };
    }
    if (kind === "link") {
      const g = lib(c.st, "goal").map((x) => ({ g: x, l: goalLinkFor(x) })).find((x) => x.l && !hintOff(hq, `link:${x.g.id}`, today));
      if (!g) continue;
      return { id: `link:${g.g.id}`, text: `“${g.g.title}” could measure itself from ${g.l.from}, with nothing to log by hand.`, actions: [{ label: "Link it", act: "hint-link", data: { id: g.g.id, link: g.l.link } }] };
    }
  }
  return null;
}

/** "Not now" waits three weeks; "never" is for good. */
export const snoozeUntil = (today) => addDays(today, 21);
