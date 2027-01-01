/* ──────────────────────────────────────────────────────────────────────────
   How each record kind's form is laid out: which fields, in what order, with
   what labels. kit.js turns a layout into a form; fields left out keep their
   values. Layouts are functions of the context, so lists (your categories,
   areas, accounts) come from your settings, never from code.
   ────────────────────────────────────────────────────────────────────────── */
import { hqOf, PRIORITIES, GOAL_AREAS } from "./records.js";

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const opts = (list) => list.map((x) => [x, cap(x)]);
const lib = (ctx, kind) => (ctx.state.library?.[`${kind}s`] || []).filter((x) => !x.archived);

/** Zones offered for an event set somewhere else (any IANA name can be typed). */
const TIME_ZONES = ["America/Los_Angeles", "America/Denver", "America/Chicago", "America/New_York", "America/Toronto", "America/Mexico_City", "America/Sao_Paulo", "Europe/London", "Europe/Dublin", "Europe/Lisbon", "Europe/Paris", "Europe/Berlin", "Europe/Madrid", "Europe/Rome", "Europe/Athens", "Africa/Johannesburg", "Asia/Dubai", "Asia/Kolkata", "Asia/Singapore", "Asia/Hong_Kong", "Asia/Tokyo", "Australia/Sydney", "Pacific/Auckland", "UTC"];

export const LAYOUTS = {
  task: (ctx) => [
    { f: "title", label: "Task", ph: "What needs doing?", focus: true, wide: true },
    { f: "due", label: "Due" }, { f: "dueTime", label: "Time (optional)" },
    { f: "priority", label: "Priority", opts: PRIORITIES.map((p) => [p, p === "none" ? "No priority" : cap(p)]) },
    { f: "category", label: "Category", type: "suggest", opts: [...new Set(lib(ctx, "task").map((t) => t.category).filter(Boolean))], ph: "e.g. Personal, Business" },
    { f: "type", label: "Kind", opts: [["task", "Task — something to do"], ["idea", "Idea — not an action yet"]] },
    { f: "estimateMin", label: "Estimate", unit: "min" },
    { f: "scheduledFor", label: "Scheduled block (optional)" }, { f: "scheduledMin", label: "Block length", unit: "min" },
    { f: "recur", label: "Repeats", after: true },
    { f: "subtasks", label: "Subtasks", type: "lines", key: "title", rows: 3 },
    { f: "leverage", label: "Could be handled with less of you?", opts: [["", "No"], ["delegate", "Delegate"], ["automate", "Automate"], ["eliminate", "Eliminate"], ["simplify", "Simplify"], ["batch", "Batch"]] },
    { f: "goalId", label: "Part of a goal", opts: [["", "—"], ...lib(ctx, "goal").map((g) => [g.id, g.title])] },
    { f: "notes", label: "Notes", rows: 3 },
    { f: "private", label: "Private (kept off-site, out of search and never named in notifications)" },
  ],
  event: (ctx) => [
    { f: "title", label: "Title", focus: true, wide: true },
    { f: "start", label: "Date" }, { f: "allDay", label: "All day" },
    { f: "startTime", label: "Starts" }, { f: "endTime", label: "Ends" },
    { f: "end", label: "Ends on (multi-day)" },
    { f: "category", label: "Category", type: "suggest", opts: [...new Set([...hqOf(ctx.state).time.categories.map((c) => c.name), ...lib(ctx, "event").map((e) => e.category).filter(Boolean)])] },
    { f: "location", label: "Location", wide: true },
    { f: "tz", label: "Time zone (only if it isn't yours)", type: "suggest", opts: TIME_ZONES, ph: "e.g. Europe/London" },
    { f: "recur", label: "Repeats" },
    { f: "remind", label: "Remind me", opts: [["", "No reminder"], ["0", "At the start"], ["10", "10 minutes before"], ["30", "30 minutes before"], ["60", "1 hour before"], ["1440", "1 day before"]], type: "choice" },
    { f: "status", label: "Status", opts: [["confirmed", "Confirmed"], ["tentative", "Tentative"], ["cancelled", "Cancelled"]] },
    { f: "notes", label: "Notes", rows: 3 },
    { f: "private", label: "Private (kept off-site, out of search and never named in notifications)" },
  ],
  timeentry: (ctx) => [
    { f: "_date", label: "Date", type: "date" },
    { f: "_start", label: "Started", type: "time" }, { f: "_end", label: "Ended", type: "time", hint: "Leave empty while it's still going" },
    { f: "category", label: "Category", opts: [["", "Unclassified"], ...hqOf(ctx.state).time.categories.map((c) => [c.id, c.name])] },
    { f: "project", label: "Project (optional)", type: "suggest", opts: [...new Set(lib(ctx, "timeentry").map((e) => e.project).filter(Boolean))] },
    { f: "note", label: "Note", wide: true },
    { f: "focus", label: "Focus session" }, { f: "isBreak", label: "Break" },
  ],
  leverage: () => [
    { f: "name", label: "Activity", ph: "e.g. Weekly invoicing", focus: true, wide: true },
    { f: "type", label: "Opportunity", opts: opts(["delegate", "automate", "eliminate", "simplify", "batch"]) },
    { f: "status", label: "Status", opts: [["idea", "Idea"], ["evaluating", "Evaluating"], ["in-progress", "In progress"], ["done", "Done — time reclaimed"], ["kept", "Keeping it"]] },
    { f: "oneTime", label: "One-time (not recurring)" },
    { f: "perWeek", label: "Times per week", step: "0.25", hint: "0.25 = monthly · 1 = weekly · 5 = weekdays" },
    { f: "minutes", label: "Minutes each time", unit: "min" },
    { f: "owner", label: "Who does it now" }, { f: "delegate", label: "Could be done by" },
    { f: "costMonthly", label: "Estimated cost a month", unit: "$" }, { f: "costOnce", label: "One-time cost", unit: "$" },
    { f: "importance", label: "Importance", opts: opts(["low", "medium", "high"]) },
    { f: "strategic", label: "Strategic value", opts: opts(["low", "medium", "high"]) },
    { f: "involvement", label: "Needs you personally", opts: [["required", "Yes"], ["partial", "Partly"], ["none", "No"]] },
    { f: "notes", label: "Notes", rows: 3 },
  ],
  journal: () => [
    { f: "date", label: "Date" }, { f: "mode", label: "Entry", opts: [["free", "Free writing"], ["morning", "Morning reflection"], ["evening", "Evening reflection"]] },
    { f: "title", label: "Title (optional)", wide: true },
    { f: "body", label: "Entry", rows: 10 },
    { f: "tags", label: "Tags" }, { f: "mood", label: "A word for today (optional, never scored)" },
  ],
  mindful: () => [
    { f: "date", label: "Date" }, { f: "at", label: "Time" },
    { f: "minutes", label: "Minutes", unit: "min", step: "0.5" },
    { f: "kind", label: "Kind", opts: opts(["meditation", "breathing", "body scan", "walk", "other"]) },
    { f: "note", label: "Note (optional)", wide: true },
  ],
  topic: (ctx) => [
    { f: "name", label: "Topic, course, skill or project", focus: true, wide: true },
    { f: "kind", label: "Kind", opts: opts(["topic", "course", "skill", "project"]) },
    { f: "status", label: "Status", opts: opts(["active", "paused", "done", "someday"]) },
    { f: "progress", label: "Progress (optional)", unit: "%" },
    { f: "url", label: "Link (optional)", wide: true },
    { f: "objective", label: "What you want to be able to do", wide: true },
    { f: "description", label: "What and why", rows: 3 },
    { f: "goalId", label: "Part of a goal", opts: [["", "—"], ...lib(ctx, "goal").map((g) => [g.id, g.title])] },
  ],
  note: (ctx) => [
    { f: "title", label: "Title", focus: true, wide: true },
    { f: "kind", label: "Kind", opts: [["note", "Note"], ["takeaway", "Key takeaway"], ["question", "Question"], ["resource", "Saved resource"]] },
    { f: "topicId", label: "Topic", opts: [["", "—"], ...lib(ctx, "topic").map((t) => [t.id, t.name])] },
    { f: "bookId", label: "From a book", opts: [["", "—"], ...lib(ctx, "book").map((b) => [b.id, b.title])] },
    { f: "url", label: "Link", wide: true },
    { f: "body", label: "Note", rows: 6 },
    { f: "tags", label: "Tags" },
    { f: "review", label: "Help me remember this (spaced review)" },
    { f: "private", label: "Private (kept off-site, out of search and never named in notifications)" },
  ],
  decision: () => [
    { f: "title", label: "Decision", focus: true, wide: true },
    { f: "date", label: "Date" }, { f: "area", label: "Area", opts: opts(["personal", "professional", "financial", "health", "other"]) },
    { f: "context", label: "Context", rows: 3 },
    { f: "options", label: "Options considered", rows: 3 },
    { f: "chosen", label: "What I chose", wide: true },
    { f: "reasoning", label: "Why: the reasoning", rows: 2 },
    { f: "assumptions", label: "Assumptions", rows: 2 }, { f: "expected", label: "Expected outcome", rows: 2 }, { f: "risks", label: "Risks", rows: 2 },
    { f: "confidence", label: "Confidence", unit: "%" }, { f: "reviewOn", label: "Review on" }, { f: "deadline", label: "Decide by" },
    { f: "outcome", label: "Actual outcome (at review)", rows: 2 }, { f: "lessons", label: "Lessons", rows: 2 },
    { f: "status", label: "Status", opts: [["open", "Open"], ["reviewed", "Reviewed"]] },
  ],
  chore: (ctx) => [
    { f: "title", label: "Task", focus: true, wide: true },
    { f: "area", label: "Area", opts: [["", "—"], ...hqOf(ctx.state).lifestyle.areas.map((a) => [a, a])] },
    { f: "minutes", label: "Takes about", unit: "min" },
    { f: "who", label: "Whose (optional)", type: "suggest", opts: ["Me", "Shared", ...new Set(lib(ctx, "chore").map((c) => c.who).filter(Boolean))], ph: "Me, Shared, a name" },
    { f: "recur", label: "Repeats", after: true },
    { f: "due", label: "Due (one-time tasks)" }, { f: "startOn", label: "Starts on" },
    { f: "optional", label: "Optional — never counts against you" }, { f: "paused", label: "Paused" },
    { f: "notes", label: "Notes", rows: 2 },
  ],
  asset: (ctx) => [
    { f: "name", label: "Name", focus: true, wide: true, ph: "e.g. Dishwasher" },
    { f: "category", label: "Kind", opts: opts(["appliance", "electronics", "furniture", "equipment", "vehicle", "system", "other"]) },
    { f: "area", label: "Area", opts: [["", "—"], ...hqOf(ctx.state).lifestyle.areas.map((a) => [a, a])] },
    { f: "brand", label: "Brand" }, { f: "model", label: "Model" },
    { f: "purchased", label: "Purchased" }, { f: "price", label: "Price", unit: "$" },
    { f: "warrantyUntil", label: "Warranty until" },
    { f: "notes", label: "Notes", rows: 2 },
    // Sprint 10: vehicles
    { f: "plate", label: "Plate (vehicles)" }, { f: "distUnit", label: "Distance in", opts: [["mi", "Miles"], ["km", "Kilometres"]] }, { f: "volUnit", label: "Fuel in", opts: [["gal", "Gallons"], ["l", "Litres"]] },
    { f: "regDue", label: "Registration due" }, { f: "insDue", label: "Insurance renews" }, { f: "insurer", label: "Insurer" },
    { f: "docIds", label: "Linked documents (manuals, receipts, insurance)", opts: lib(ctx, "doc").map((d) => [d.id, d.title]) },
  ],
  supply: (ctx) => [
    { f: "name", label: "Item", focus: true, wide: true, ph: "e.g. Dish soap" },
    { f: "category", label: "Category", type: "suggest", opts: [...new Set(lib(ctx, "supply").map((s) => s.category).filter(Boolean))] },
    { f: "area", label: "Kept in (room)", opts: [["", "—"], ...hqOf(ctx.state).lifestyle.areas.map((a) => [a, a])] },
    { f: "status", label: "Stock", opts: [["ok", "Stocked"], ["low", "Running low"], ["out", "Out"]] },
    { f: "onList", label: "On the shopping list" },
    { f: "purchased", label: "Last bought" }, { f: "everyDays", label: "Usually lasts", unit: "days" },
    { f: "preferred", label: "Preferred product", wide: true },
    { f: "note", label: "Note", wide: true },
    { f: "who", label: "Who usually buys it (optional)", type: "suggest", opts: ["Me", "Shared"] },
  ],
  renewal: () => [
    { f: "title", label: "What", focus: true, wide: true, ph: "e.g. Passport, car insurance" },
    { f: "type", label: "Kind", opts: opts(["document", "membership", "subscription", "insurance", "warranty", "appointment", "registration", "other"]) },
    { f: "due", label: "Due / expires" }, { f: "remindDays", label: "Remind me", unit: "days before" },
    { f: "recur", label: "Renews" },
    { f: "provider", label: "Provider" }, { f: "cost", label: "Cost", unit: "$" },
    { f: "reference", label: "Reference (not an ID number)", hint: "A nickname or the last few characters — never store a full document or account number here." },
    { f: "status", label: "Status", opts: [["active", "Active"], ["done", "Done"], ["cancelled", "Cancelled"]] },
    { f: "notes", label: "Notes", rows: 2 },
  ],
  checklist: () => [
    { f: "title", label: "Checklist", focus: true, wide: true },
    { f: "items", label: "Items", type: "lines", key: "text", rows: 8 },
    { f: "template", label: "Keep as a reusable template" },
  ],
  trip: (ctx) => [
    { f: "name", label: "Trip", focus: true, wide: true }, { f: "destination", label: "Destination", wide: true },
    { f: "start", label: "Leaving" }, { f: "end", label: "Back" },
    { f: "with", label: "With (optional)", type: "multi", opts: lib(ctx, "person").slice().sort((a, b) => a.name.localeCompare(b.name)).map((p) => [p.id, p.name]), empty: "Add people on the People page to choose them here." },
    { f: "status", label: "Status", opts: opts(["idea", "planned", "booked", "done", "cancelled"]) },
    { f: "budget", label: "Budget (optional)", unit: "$" },
    { f: "packing", label: "Packing list", type: "lines", key: "text", rows: 6 },
    { f: "notes", label: "Notes", rows: 3 },
    { f: "memories", label: "Memories (after)", rows: 3 },
    { f: "review", label: "Looking back: what to remember next time", rows: 2 },
  ],
  person: () => [
    { f: "name", label: "Name", focus: true, wide: true }, { f: "relation", label: "Relationship" },
    { f: "birthday", label: "Birthday", ph: "MM-DD or YYYY-MM-DD" }, { f: "anniversary", label: "Anniversary", ph: "MM-DD or YYYY-MM-DD" },
    { f: "gifts", label: "Gift ideas", rows: 3 },
    { f: "notes", label: "Notes", rows: 3 },
  ],
  experience: (ctx) => [
    { f: "title", label: "Experience", focus: true, wide: true },
    { f: "kind", label: "Kind", opts: [["idea", "Idea"], ["date", "Date idea"], ["place", "Place to visit"], ["activity", "Activity to try"], ["bucket", "Bucket list"], ["memory", "Memory"]] },
    { f: "status", label: "Status", opts: opts(["someday", "planned", "done"]) },
    { f: "date", label: "Date" }, { f: "endDate", label: "Until (if it lasted)" }, { f: "with", label: "With" }, { f: "place", label: "Where (your words)" }, { f: "cost", label: "Cost", unit: "$" },
    // Sprint 10: the life archive
    { f: "category", label: "Theme", opts: [["", "—"], ["adventure", "Adventure"], ["restaurant", "Restaurant"], ["concert", "Concert"], ["event", "Event"], ["celebration", "Celebration"], ["achievement", "Achievement"], ["friendship", "Friendship"], ["travel", "Travel"], ["milestone", "Milestone"], ["first", "A first"], ["other", "Other"]] },
    { f: "people", label: "People", opts: lib(ctx, "person").map((p) => [p.id, p.name]) },
    { f: "tripId", label: "Part of a trip", opts: [["", "—"], ...lib(ctx, "trip").map((t) => [t.id, t.name])] },
    { f: "tags", label: "Tags" }, { f: "favorite", label: "A favourite" }, { f: "highlight", label: "One of the year's highlights" },
    { f: "notes", label: "Notes", rows: 3 },
  ],
  account: (ctx) => [
    { f: "name", label: "Account name", focus: true, wide: true, ph: "e.g. Everyday checking" },
    { f: "type", label: "Type", opts: [["checking", "Checking"], ["savings", "Savings"], ["cash", "Cash"], ["investment", "Investment"], ["retirement", "Retirement"], ["credit", "Credit card"], ["loan", "Loan"], ["asset", "Other asset"], ["liability", "Other liability"]] },
    { f: "institution", label: "Institution" }, { f: "currency", label: "Currency", ph: hqOf(ctx.state).wealth.currency },
    { f: "last4", label: "Last 4 digits (optional)" },
    { f: "scope", label: "Personal or business", opts: [["personal", "Personal"], ["business", "Business (kept apart from personal totals)"]] },
    { f: "liquid", label: "Available as cash (liquid)" }, { f: "exclude", label: "Leave out of net worth" },
    { f: "notes", label: "Notes", rows: 2 },
  ],
  txn: (ctx) => {
    const h = hqOf(ctx.state).wealth;
    return [
      { f: "date", label: "Date" }, { f: "amount", label: "Amount", hint: "Money in is positive, money out negative — or pick the kind and type a plain amount." },
      { f: "kind", label: "Kind", opts: [["expense", "Expense"], ["income", "Income"], ["transfer", "Transfer between accounts"], ["refund", "Refund"], ["reimbursement", "Reimbursement (money back for something you paid)"], ["payment", "Card or loan payment"]] },
      { f: "accountId", label: "Account", opts: [["", "—"], ...lib(ctx, "account").map((a) => [a.id, a.name])] },
      { f: "toAccountId", label: "To account (transfers, payments)", opts: [["", "—"], ...lib(ctx, "account").map((a) => [a.id, a.name])] },
      { f: "category", label: "Category", type: "suggest", opts: [...h.spend, ...h.income] },
      { f: "merchant", label: "Merchant or source", wide: true },
      { f: "exceptional", label: "One-off (travel, a big purchase) — shown apart from usual spending" },
      { f: "tripId", label: "Spent on a trip", opts: [["", "—"], ...lib(ctx, "trip").map((t) => [t.id, t.name])] },
      { f: "note", label: "Note", wide: true },
    ];
  },
  bill: (ctx) => [
    { f: "name", label: "Name", focus: true, wide: true },
    { f: "kind", label: "Kind", opts: opts(["bill", "subscription", "debt", "insurance", "other"]) },
    { f: "amount", label: "Amount", unit: hqOf(ctx.state).wealth.currency }, { f: "due", label: "Next due" },
    { f: "recur", label: "Repeats" },
    { f: "category", label: "Category", type: "suggest", opts: hqOf(ctx.state).wealth.spend },
    { f: "accountId", label: "Paid from", opts: [["", "—"], ...lib(ctx, "account").map((a) => [a.id, a.name])] },
    { f: "autopay", label: "Autopay" }, { f: "remindDays", label: "Remind me", unit: "days before" },
    { f: "status", label: "Status", opts: opts(["active", "paused", "cancelled"]) },
    { f: "notes", label: "Notes", wide: true },
  ],
  fgoal: (ctx) => [
    { f: "name", label: "Goal", focus: true, wide: true, ph: "e.g. Emergency fund" },
    { f: "kind", label: "Kind", opts: [["savings", "Savings"], ["emergency", "Emergency reserve"], ["purchase", "Planned purchase"], ["debt", "Pay off debt"], ["milestone", "Milestone"]] },
    { f: "target", label: "Target", unit: hqOf(ctx.state).wealth.currency }, { f: "deadline", label: "By (optional)" },
    { f: "accountId", label: "Tracks an account (optional)", opts: [["", "— I'll record contributions"], ...lib(ctx, "account").map((a) => [a.id, a.name])] },
    { f: "monthly", label: "Planned a month (optional)" },
    { f: "status", label: "Status", opts: opts(["active", "paused", "done"]) },
    { f: "notes", label: "Notes", rows: 2 },
  ],
  bizmetric: () => [
    { f: "period", label: "Month or date" },
    { f: "metric", label: "Metric", opts: [["revenue", "Revenue"], ["profit", "Profit"], ["owner-pay", "Owner pay"], ["hours", "Hours on the business"], ["reclaimed", "Hours reclaimed"], ["milestone", "Milestone"], ["other", "Other"]] },
    { f: "value", label: "Value" }, { f: "label", label: "Label", wide: true },
    { f: "source", label: "Source", ph: "e.g. Specular HQ monthly report" }, { f: "note", label: "Note", wide: true },
  ],
  goal: (ctx) => [
    { f: "title", label: "Goal", focus: true, wide: true },
    { f: "area", label: "Area", opts: GOAL_AREAS.map((a) => [a.id, a.name]) },
    { f: "horizon", label: "Horizon", opts: [["lifetime", "Lifetime"], ["vision", "Vision"], ["5-year", "Five years"], ["multi-year", "A few years"], ["year", "This year"], ["quarter", "This quarter"], ["month", "This month"], ["week", "This week"], ["open", "Open-ended"]] },
    { f: "parent", label: "Part of a bigger goal", opts: [["", "—"], ...lib(ctx, "goal").filter((g) => g.id !== ctx._editing && g.parent !== ctx._editing).map((g) => [g.id, g.title])] },
    { f: "status", label: "Status", opts: [["planned", "Planned"], ["active", "Active"], ["paused", "Paused"], ["completed", "Completed"], ["abandoned", "Stopped (kept with its lessons)"], ["archived", "Archived"]] },
    { f: "priority", label: "Priority", opts: opts(["low", "medium", "high"]) },
    { f: "hoursPerWeek", label: "Hours a week it asks for", unit: "h" }, { f: "budget", label: "Budget (optional)" },
    { f: "start", label: "Started" }, { f: "target", label: "Target date (optional)" },
    { f: "measure", label: "Measured by", opts: [["milestones", "Milestones"], ["number", "A number I update"], ["linked", "A number another department keeps"], ["done", "Done or not"]] },
    { f: "link", label: "Linked number", opts: [["", "—"], ["weight", "Weight (7-day average)"], ["reading-total", "Reading minutes (total since start)"], ["books-done", "Books finished"], ["savings", "A savings goal's balance"], ["networth", "Net worth"], ["debt", "Total debt (cards, loans): counts down"], ["focus-week", "Focus hours this week"]] },
    { f: "startValue", label: "Starting value" }, { f: "targetValue", label: "Target value" }, { f: "unit", label: "Unit" },
    { f: "milestones", label: "Milestones", type: "lines", key: "title", rows: 4 },
    { f: "dependsOn", label: "Waits on (other goals)", type: "multi", opts: lib(ctx, "goal").filter((g) => g.id !== ctx._editing).map((g) => [g.id, g.title]) },
    { f: "related", label: "Related goals (Life Map links)", type: "multi", opts: lib(ctx, "goal").filter((g) => g.id !== ctx._editing).map((g) => [g.id, g.title]) },
    { f: "motivation", label: "Why it matters", rows: 2 },
    { f: "reviewOn", label: "Review on" },
    { f: "description", label: "Notes", rows: 2 },
    { f: "lessons", label: "Lessons (when it's finished, paused or stopped)", rows: 2 },
  ],
  habit: () => [
    { f: "title", label: "Habit", focus: true, wide: true, ph: "e.g. Read before bed" },
    { f: "area", label: "Area", opts: opts(["health", "appearance", "time", "mind", "wealth", "lifestyle", "personal"]) },
    { f: "link", label: "Counted from", opts: [["", "I tick it myself"], ["reading", "Reading minutes (Mind)"], ["workout", "Workouts (Health)"], ["grooming", "Grooming routine complete (Appearance)"], ["focus", "Focus minutes (Time)"], ["meditation", "Meditation minutes (Mind)"], ["journal", "A journal entry (Mind)"], ["steps", "Steps (Health)"], ["water", "Water (Health)"], ["sleep", "Sleep hours (Health)"]] },
    { f: "kind", label: "Kind", opts: [["check", "Done / not done"], ["quantity", "An amount"], ["duration", "Minutes"]] },
    { f: "target", label: "Target (amounts and minutes)" }, { f: "unit", label: "Unit" },
    { f: "freq", label: "How often", opts: [["daily", "Every day"], ["weekdays", "On chosen days"], ["perWeek", "Times a week"], ["perMonth", "Times a month"]] },
    { f: "times", label: "Times (a week or month)" },
    { f: "days", label: "Which days (for “on chosen days”)", type: "weekdays" },
    { f: "optional", label: "Optional — never counts against you" }, { f: "paused", label: "Paused" },
    { f: "notes", label: "Notes", rows: 2 },
  ],
};

LAYOUTS.purchase = () => [
  { f: "item", label: "What", wide: true, focus: true }, { f: "merchant", label: "From" }, { f: "date", label: "Bought on" },
  { f: "amount", label: "Paid (money out is negative)" }, { f: "orderId", label: "Order number" },
  { f: "status", label: "Status", opts: [["ordered", "Ordered"], ["shipped", "Shipped"], ["delivered", "Delivered"], ["returned", "Returned"], ["cancelled", "Cancelled"], ["unknown", "Not known"]] },
  { f: "carrier", label: "Carrier" }, { f: "tracking", label: "Tracking number" },
  { f: "returnBy", label: "Can be returned until" }, { f: "warrantyUntil", label: "Warranty until" },
  { f: "notes", label: "Notes", rows: 2 },
];
LAYOUTS.doc = () => [
  { f: "title", label: "What it is", wide: true }, { f: "issuer", label: "From (issuer)" }, { f: "expires", label: "Expires" },
  { f: "remindDays", label: "Remind me (days before)" }, { f: "notes", label: "Notes", rows: 3 },
];
LAYOUTS.holding = (ctx) => [
  { f: "symbol", label: "Symbol" }, { f: "name", label: "Name" },
  { f: "accountId", label: "Account", type: "choice", opts: lib(ctx, "account").map((a) => [a.id, a.name]) },
  { f: "assetClass", label: "Asset class", opts: [["stock", "Stocks"], ["fund", "Funds"], ["bond", "Bonds"], ["cash", "Cash"], ["crypto", "Crypto"], ["other", "Other"]] },
  { f: "qty", label: "Units" }, { f: "price", label: "Price" }, { f: "value", label: "Value" },
  { f: "cost", label: "Total cost basis (leave empty if unknown)" }, { f: "asOf", label: "As of" },
];
LAYOUTS.trade = (ctx) => [
  { f: "date", label: "Date" },
  { f: "accountId", label: "Account", type: "choice", opts: lib(ctx, "account").map((a) => [a.id, a.name]) },
  { f: "action", label: "What happened", opts: [["buy", "Bought"], ["sell", "Sold"], ["dividend", "Dividend"], ["interest", "Interest"], ["reinvest", "Reinvested"], ["fee", "Fee"], ["deposit", "Deposit"], ["withdrawal", "Withdrawal"], ["transfer_in", "Transferred in"], ["transfer_out", "Transferred out"], ["split", "Split"], ["convert", "Converted"], ["other", "Other"]] },
  { f: "symbol", label: "Symbol" }, { f: "name", label: "Name" },
  { f: "qty", label: "Units (bought +, sold −)" }, { f: "price", label: "Price" }, { f: "amount", label: "Cash in (+) or out (−)" }, { f: "fees", label: "Fees" },
  { f: "note", label: "Note", wide: true },
];

/* ── Sprint 08: how each form behaves (applied on top of the layouts above) ──
   adv: fields under "More details" (a new record asks only for the rest)
   quick: quick date chips, "future" (due, starts, reviews) or "past" (when it happened)
   remember: a new record starts with your last choice for these (this device; never an amount)
   icons: tiles with an icon per option;  seg: a segmented control even with longer labels
   presets: tap-to-fill values;  stepper: − / + around the exact number
   when: show a field only when another has one of these values ("f.kind=quantity,duration") */
const ICO = {
  leverage: { delegate: "people", automate: "bolt", eliminate: "x", simplify: "spark", batch: "grid" },
  asset: { appliance: "home", electronics: "bolt", furniture: "box", equipment: "gear", vehicle: "car", system: "sliders", other: "dots" },
  renewal: { document: "file", membership: "ticket", subscription: "repeat", insurance: "shield", warranty: "check", appointment: "calendar", registration: "car", other: "dots" },
  experience: { idea: "bulb", date: "star", place: "pin", activity: "spark", bucket: "goals", memory: "camera" },
  account: { checking: "wallet", savings: "piggy", cash: "coins", investment: "trend", retirement: "hourglass", credit: "card", loan: "bank", asset: "home", liability: "scale" },
  txn: { expense: "receipt", income: "trend", transfer: "repeat", refund: "undo", reimbursement: "handshake", payment: "card" },
  fgoal: { savings: "piggy", emergency: "shield", purchase: "bag", debt: "bank", milestone: "goals" },
  goal: { milestones: "goals", number: "trend", linked: "link", done: "check" },
  purchase: { ordered: "box", shipped: "route", delivered: "check", returned: "undo", cancelled: "x", unknown: "dots" },
  habitArea: { health: "health", appearance: "appearance", time: "time", mind: "mind", wealth: "wealth", lifestyle: "lifestyle", personal: "star" },
};
const ENHANCE = {
  task: { adv: ["dueTime", "type", "scheduledFor", "scheduledMin", "recur", "subtasks", "leverage", "goalId", "notes", "private"], quick: { due: "future" }, seg: ["priority"] },
  timeentry: { adv: ["note", "focus", "isBreak"], quick: { _date: "past" } },
  leverage: { adv: ["oneTime", "owner", "delegate", "costMonthly", "costOnce", "importance", "strategic", "involvement", "notes"], icons: { type: ICO.leverage }, presets: { perWeek: [[0.25, "Monthly"], [1, "Weekly"], [5, "Weekdays"]] } },
  mindful: { adv: ["at", "note"], quick: { date: "past" }, presets: { minutes: [5, 10, 15, 20, 30] } },
  topic: { adv: ["url", "objective", "description", "goalId"], stepper: { progress: { min: 0, max: 100, step: 5 } } },
  note: { adv: ["topicId", "bookId", "url", "tags", "review", "private"] },
  decision: { adv: ["reasoning", "assumptions", "expected", "risks", "outcome", "lessons", "status"], quick: { date: "past", reviewOn: "future" }, stepper: { confidence: { min: 0, max: 100, step: 5 } } },
  chore: { adv: ["who", "due", "startOn", "optional", "paused", "notes"], quick: { due: "future", startOn: "future" } },
  asset: { adv: ["brand", "model", "purchased", "price", "warrantyUntil", "notes"], icons: { category: ICO.asset }, quick: { purchased: "past" } },
  supply: { adv: ["purchased", "everyDays", "preferred", "note", "who"], quick: { purchased: "past" }, remember: ["category"], stepper: { everyDays: { min: 1, max: 365, step: 1 } } },
  renewal: { adv: ["remindDays", "provider", "cost", "reference", "status", "notes"], icons: { type: ICO.renewal }, quick: { due: "future" }, stepper: { remindDays: { min: 0, max: 120, step: 1 } } },
  person: { adv: ["anniversary", "gifts", "notes"], presets: { relation: ["Partner", "Family", "Friend", "Colleague", "Client"] } },
  experience: { adv: ["with", "place", "cost", "endDate", "category", "people", "tripId", "tags", "favorite", "highlight", "notes"], icons: { kind: ICO.experience }, quick: { date: "future" } },
  account: { adv: ["currency", "last4", "scope", "liquid", "exclude", "notes"], icons: { type: ICO.account } },
  txn: { adv: ["toAccountId", "exceptional", "tripId", "note"], icons: { kind: ICO.txn }, quick: { date: "past" }, remember: ["accountId"], order: ["amount", "kind", "merchant", "category", "date", "accountId"],
    relabel: { kind: { transfer: "Transfer", reimbursement: "Reimbursement", payment: "Card or loan payment" } } },
  fgoal: { adv: ["accountId", "status", "notes"], icons: { kind: ICO.fgoal }, quick: { deadline: "future" } },
  bizmetric: { adv: ["label", "source", "note"] },
  goal: { adv: ["parent", "status", "priority", "start", "hoursPerWeek", "budget", "dependsOn", "related", "motivation", "reviewOn", "description", "lessons"], icons: { measure: ICO.goal, area: null }, quick: { target: "future", reviewOn: "future", start: "past" },
    relabel: { measure: { number: "A number", linked: "Linked number", done: "Done or not" } },
    subs: { measure: { milestones: "Steps you tick off", number: "You update it", linked: "Another department keeps it", done: "Finished or not" } },
    when: { link: "f.measure=linked", startValue: "f.measure=number,linked", targetValue: "f.measure=number,linked", unit: "f.measure=number,linked", milestones: "f.measure=milestones" } },
  habit: { adv: ["optional", "paused", "notes"], icons: { area: ICO.habitArea }, seg: ["freq"], stepper: { times: { min: 1, max: 31, step: 1 } },
    when: { target: "f.kind=quantity,duration", unit: "f.kind=quantity", times: "f.freq=perWeek,perMonth", days: "f.freq=weekdays" }, order: ["title", "kind", "target", "unit", "freq", "times", "days", "link", "area"] },
  purchase: { adv: ["orderId", "carrier", "tracking", "warrantyUntil", "notes"], icons: { status: ICO.purchase }, quick: { date: "past", returnBy: "future", warrantyUntil: "future" }, remember: [] },
  holding: { adv: ["assetClass", "cost", "asOf"], remember: ["accountId"], quick: { asOf: "past" } },
  trade: { adv: ["name", "fees", "note"], remember: ["accountId"], quick: { date: "past" } },
  checklist: {},
};
/** Values that depend on your records: merchants you've used, and what usually goes with them. */
const DYN = {
  txn: (ctx) => {
    const seen = new Map();
    for (const t of lib(ctx, "txn").slice().sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")))) {
      const m = String(t.merchant || "").trim();
      if (!m || seen.has(m.toLowerCase())) continue;
      const fill = {};
      if (t.category) fill["f.category"] = t.category;
      if (t.accountId) fill["f.accountId"] = t.accountId;
      if (t.kind && t.kind !== "expense") fill["f.kind"] = t.kind;
      seen.set(m.toLowerCase(), { m, fill });
      if (seen.size >= 150) break;
    }
    return { merchant: { type: "suggest", opts: [...seen.values()].map((x) => x.m), chips: 0, fill: Object.fromEntries([...seen].map(([k, v]) => [k, v.fill])),
      hint: "A merchant you've used before fills in its usual category and account." } };
  },
  purchase: (ctx) => ({ merchant: { type: "suggest", opts: [...new Set(lib(ctx, "purchase").map((x) => x.merchant).filter(Boolean))], chips: 5 } }),
  account: (ctx) => ({ institution: { type: "suggest", opts: [...new Set(lib(ctx, "account").map((x) => x.institution).filter(Boolean))], chips: 5 } }),
  holding: (ctx) => ({ accountId: { opts: lib(ctx, "account").filter((a) => ["investment", "retirement"].includes(a.type)).map((a) => [a.id, a.name]) } }),
};
/** Amounts and other figures are never pre-filled from last time, whatever a layout asks (tested in s8security). */
export const NEVER_REMEMBER = /amount|price|cost|balance|target|payment|principal|fee|value|total|qty|quantity/i;
function enhance(kind, list, ctx) {
  const e = ENHANCE[kind];
  if (!e) return list;
  const dyn = DYN[kind] && ctx?.state ? DYN[kind](ctx) : {};
  let out = list.map((L) => {
    const x = { ...L, ...(dyn[L.f] || {}) };
    if (e.adv?.includes(L.f)) x.adv = true;
    if (e.quick?.[L.f]) x.quick = e.quick[L.f];
    if (e.remember?.includes(L.f) && !NEVER_REMEMBER.test(L.f) && L.type !== "money") x.remember = true;
    if (e.icons && L.f in e.icons && e.icons[L.f]) x.icons = e.icons[L.f];
    if (e.seg?.includes(L.f)) x.seg = true;
    if (e.presets?.[L.f]) x.presets = e.presets[L.f];
    if (e.stepper?.[L.f]) x.stepper = e.stepper[L.f];
    if (e.when?.[L.f]) x.when = e.when[L.f];
    if (e.relabel?.[L.f] && L.opts) x.opts = L.opts.map(([v, l]) => [v, e.relabel[L.f][v] || l]);
    if (e.subs?.[L.f]) x.subs = e.subs[L.f];
    return x;
  });
  if (e.order) { const rank = (f) => { const i = e.order.indexOf(f); return i < 0 ? 999 : i; }; out = out.map((L, i) => [L, i]).sort((a, b) => rank(a[0].f) - rank(b[0].f) || a[1] - b[1]).map(([L]) => L); }
  return out;
}
export const layoutFor = (kind, ctx) => enhance(kind, LAYOUTS[kind] ? LAYOUTS[kind](ctx) : [{ f: "title", label: "Title" }], ctx);

/* Sprint 10: long-term health records. Values are typed exactly as on the paper; nothing is interpreted. */
const provOpts = (ctx) => [["", "—"], ...lib(ctx, "provider").map((p) => [p.id, p.name])];
LAYOUTS.provider = () => [
  { f: "name", label: "Name", focus: true, wide: true, ph: "Dr. Example, or a clinic" },
  { f: "type", label: "Kind", opts: opts(["doctor", "dentist", "optometrist", "specialist", "therapist", "pharmacy", "clinic", "other"]) },
  { f: "specialty", label: "Specialty" }, { f: "phone", label: "Phone" },
  { f: "address", label: "Address", wide: true }, { f: "portal", label: "Patient portal link", wide: true },
  { f: "notes", label: "Notes", rows: 2 },
];
LAYOUTS.appointment = (ctx) => [
  { f: "reason", label: "What it's for", focus: true, wide: true, ph: "Annual checkup" },
  { f: "date", label: "Date" }, { f: "time", label: "Time" },
  { f: "type", label: "Kind", opts: opts(["checkup", "dental", "vision", "specialist", "lab", "therapy", "vaccination", "procedure", "other"]) },
  { f: "providerId", label: "With", opts: provOpts(ctx) },
  { f: "status", label: "Status", opts: [["planned", "Planned"], ["done", "Done"], ["cancelled", "Cancelled"]] },
  { f: "followUp", label: "Follow-up date (if given)" },
  { f: "notes", label: "Notes (what was said, in your words)", rows: 3 },
];
LAYOUTS.labresult = (ctx) => [
  { f: "test", label: "Test, as printed", focus: true, wide: true, ph: "e.g. Hemoglobin A1c" },
  { f: "date", label: "Date" }, { f: "panel", label: "Panel (optional)", type: "suggest", opts: [...new Set(lib(ctx, "labresult").map((l) => l.panel).filter(Boolean))] },
  { f: "value", label: "Result, exactly as printed" }, { f: "unit", label: "Unit, as printed" },
  { f: "range", label: "Reference range, as printed", ph: "e.g. 4.0–5.6" }, { f: "flag", label: "Flag the lab printed (if any)", ph: "e.g. H" },
  { f: "providerId", label: "Ordered by or lab", opts: provOpts(ctx) },
  { f: "notes", label: "Notes", rows: 2 },
];
LAYOUTS.medication = (ctx) => [
  { f: "name", label: "Name", focus: true, wide: true },
  { f: "kind", label: "Kind", opts: [["medication", "Medication"], ["supplement", "Supplement"]] },
  { f: "dose", label: "Dose, as prescribed or on the label" }, { f: "form", label: "Form", ph: "tablet, drops…" },
  { f: "schedule", label: "When to take it, as you were told", wide: true, ph: "Once a day with food" },
  { f: "start", label: "Started" }, { f: "end", label: "Stopped or ends" },
  { f: "prescriberId", label: "Prescribed by", opts: provOpts(ctx) },
  { f: "purpose", label: "What it's for, as you were told", wide: true },
  { f: "status", label: "Status", opts: [["active", "Taking it"], ["paused", "Paused"], ["stopped", "Stopped"]] },
  { f: "refillOn", label: "Refill by" },
  { f: "notes", label: "Notes", rows: 2 },
];
LAYOUTS.vaccination = (ctx) => [
  { f: "name", label: "Vaccine", focus: true, wide: true },
  { f: "date", label: "Date given" }, { f: "dose", label: "Dose", ph: "e.g. 2 of 2, booster" },
  { f: "providerId", label: "Given by", opts: provOpts(ctx) }, { f: "lot", label: "Lot number (optional)" },
  { f: "nextDue", label: "Next dose, if you were given a date" },
  { f: "notes", label: "Notes", rows: 2 },
];
LAYOUTS.medhistory = (ctx) => [
  { f: "title", label: "What", focus: true, wide: true },
  { f: "kind", label: "Kind", opts: [["condition", "Condition"], ["allergy", "Allergy"], ["surgery", "Surgery or procedure"], ["injury", "Injury"], ["symptom", "Symptom"], ["family", "Family history"], ["milestone", "Milestone"], ["other", "Other"]] },
  { f: "date", label: "Since or on" }, { f: "end", label: "Until (if over)" },
  { f: "status", label: "Status", opts: [["ongoing", "Ongoing"], ["monitoring", "Being monitored"], ["resolved", "Resolved"], ["historical", "In the past"]] },
  { f: "bodyPart", label: "Where (optional)" }, { f: "severity", label: "In your words (optional)", ph: "mild, a nuisance…" },
  { f: "providerId", label: "Looked after by", opts: provOpts(ctx) },
  { f: "notes", label: "Notes", rows: 3 },
];
LAYOUTS.screening = () => [
  { f: "title", label: "Reminder", focus: true, wide: true, ph: "Dental cleaning" },
  { f: "everyMonths", label: "Every", unit: "months" }, { f: "last", label: "Last done" },
  { f: "providerType", label: "Who does it", ph: "dentist, optometrist…" },
  { f: "paused", label: "Paused" }, { f: "notes", label: "Notes", rows: 2 },
];

/* Sprint 10: wardrobe (photos are added from the closet card, made on this device) */
LAYOUTS.garment = (ctx) => [
  { f: "name", label: "Name", focus: true, wide: true, ph: "Navy linen shirt" },
  { f: "category", label: "Kind", opts: [["top", "Top"], ["bottom", "Bottom"], ["dress", "Dress"], ["outerwear", "Outerwear"], ["shoes", "Shoes"], ["accessory", "Accessory"], ["watch", "Watch"], ["jewelry", "Jewellery"], ["bag", "Bag"], ["other", "Other"]] },
  { f: "status", label: "Status", opts: [["owned", "I own it"], ["wishlist", "Wishlist"], ["donated", "Donated"], ["sold", "Sold"], ["lost", "Lost"]] },
  { f: "brand", label: "Brand", type: "suggest", opts: [...new Set(lib(ctx, "garment").map((g) => g.brand).filter(Boolean))] }, { f: "size", label: "Size" },
  { f: "colors", label: "Colours" }, { f: "material", label: "Material" },
  { f: "price", label: "Price", unit: "" }, { f: "currency", label: "Currency", ph: "USD" }, { f: "purchased", label: "Bought" },
  { f: "condition", label: "Condition", opts: [["good", "Good"], ["new", "New"], ["worn", "Worn"], ["needs repair", "Needs repair"]] },
  { f: "seasons", label: "Seasons", rows: 1, ph: "summer, winter" }, { f: "occasions", label: "Occasions", rows: 1, ph: "work, dinner" },
  { f: "link", label: "Link (for a wishlist piece)", wide: true }, { f: "notes", label: "Notes", rows: 2 },
];
LAYOUTS.look = () => [
  { f: "date", label: "Date", focus: true },
  { f: "kind", label: "What", opts: [["haircut", "Haircut"], ["color", "Colour"], ["style", "Styling"], ["beard", "Beard"], ["nails", "Nails"], ["brows", "Brows"], ["other", "Other"]] },
  { f: "where", label: "Where" }, { f: "who", label: "With" },
  { f: "cost", label: "Cost", unit: "" }, { f: "currency", label: "Currency", ph: "USD" },
  { f: "note", label: "Notes (what you asked for, what to say next time)", rows: 3 },
];

/* Sprint 10: values, boundaries, rules and lessons */
LAYOUTS.principle = () => [
  { f: "text", label: "In a few words", focus: true, wide: true },
  { f: "kind", label: "Kind", opts: [["value", "A value"], ["boundary", "A boundary"], ["rule", "A rule I live by"], ["lesson", "A lesson"]] },
  { f: "why", label: "Why it matters, or where it came from", rows: 3 },
  { f: "from", label: "Learned from (optional)" }, { f: "date", label: "Date" }, { f: "tags", label: "Tags" },
];

/* Sprint 10: projects, collections, digital life */
LAYOUTS.project = (ctx) => [
  { f: "title", label: "Project", focus: true, wide: true, ph: "Build a standing desk" },
  { f: "kind", label: "Kind", opts: [["personal", "Personal"], ["creative", "Creative"], ["side", "Side project"], ["home", "Home"], ["learning", "Learning"], ["other", "Other"]] },
  { f: "status", label: "Status", opts: [["idea", "Idea"], ["planned", "Planned"], ["active", "Active"], ["paused", "Paused"], ["done", "Done"], ["dropped", "Dropped"]] },
  { f: "start", label: "Start" }, { f: "target", label: "Target date" },
  { f: "budget", label: "Budget" }, { f: "currency", label: "Currency", ph: hqOf(ctx.state).wealth.currency },
  { f: "milestones", label: "Milestones", type: "lines", key: "title", rows: 3 },
  { f: "checklist", label: "Checklist", type: "lines", key: "text", rows: 4 },
  { f: "dependsOn", label: "Waits on (other projects)", type: "multi", opts: lib(ctx, "project").filter((p) => p.id !== ctx._editing).map((p) => [p.id, p.title]) },
  { f: "goalId", label: "Part of a goal", opts: [["", "—"], ...lib(ctx, "goal").map((g) => [g.id, g.title])] },
  { f: "tags", label: "Tags" }, { f: "notes", label: "Notes", rows: 3 },
];
LAYOUTS.collection = () => [
  { f: "name", label: "Collection", focus: true, wide: true, ph: "Watches" },
  { f: "type", label: "Kind", opts: [["books", "Books"], ["fragrances", "Fragrances"], ["watches", "Watches"], ["clothing", "Clothing"], ["electronics", "Electronics"], ["collectibles", "Collectibles"], ["games", "Games"], ["memorabilia", "Memorabilia"], ["art", "Art"], ["other", "Other"]] },
  { f: "fields", label: "Details you track for each item (commas)", rows: 1, ph: "Movement, Year, Reference" }, { f: "notes", label: "Notes", rows: 2 },
];
LAYOUTS.collectible = (ctx) => [
  { f: "name", label: "Item", focus: true, wide: true },
  { f: "collectionId", label: "Collection", opts: lib(ctx, "collection").map((c) => [c.id, c.name]) },
  { f: "status", label: "Status", opts: [["owned", "Own it"], ["wishlist", "Wishlist"], ["sold", "Sold"], ["gifted", "Gifted"], ["lost", "Lost"]] },
  { f: "acquired", label: "Acquired" }, { f: "price", label: "Paid" }, { f: "currency", label: "Currency", ph: "USD" },
  { f: "condition", label: "Condition" }, { f: "location", label: "Kept where" },
  { f: "value", label: "Estimated value (optional)" }, { f: "valueSource", label: "Where that estimate came from" }, { f: "valueDate", label: "Estimate date" },
  { f: "attrs", label: "Details (one per line: Name: value)", type: "lines", key: "k", rows: 3 },
  { f: "docIds", label: "Linked documents (receipt, insurance)", opts: lib(ctx, "doc").map((d) => [d.id, d.title]) },
  { f: "tags", label: "Tags" }, { f: "notes", label: "Notes", rows: 2 },
];
LAYOUTS.digital = (ctx) => [
  { f: "name", label: "Name", focus: true, wide: true, ph: "Personal email" },
  { f: "kind", label: "Kind", opts: [["account", "Account"], ["service", "Service"], ["software", "Software"], ["device", "Device"], ["domain", "Domain"], ["license", "Licence"], ["asset", "Digital asset"]] },
  { f: "provider", label: "Provider" }, { f: "url", label: "Link", wide: true }, { f: "owner", label: "Whose" },
  { f: "secretIn", label: "Where its password lives (never the password)", opts: [["", "Not noted"], ["password manager", "Password manager"], ["hardware key", "Hardware key"], ["written at home", "Written down at home"], ["other", "Somewhere else"]] },
  { f: "pmEntry", label: "Password-manager entry name (a reference)" },
  { f: "twofa", label: "Two-step sign-in", opts: [["unknown", "Not sure"], ["app", "Authenticator app"], ["key", "Security key or passkey"], ["sms", "Text message"], ["none", "Off"]] },
  { f: "recovery", label: "Recovery options", opts: [["unknown", "Not sure"], ["set", "Set up"], ["missing", "Not set up"]] },
  { f: "renews", label: "Renews" }, { f: "cost", label: "Cost" }, { f: "currency", label: "Currency", ph: hqOf(ctx.state).wealth.currency },
  { f: "billId", label: "Paid as (a subscription in Wealth)", opts: [["", "—"], ...lib(ctx, "bill").map((b) => [b.id, b.name])] },
  { f: "warrantyUntil", label: "Warranty until (devices)" }, { f: "serial4", label: "Last 4 of serial (optional)" },
  { f: "backupEvery", label: "Back up every", unit: "days" }, { f: "lastBackup", label: "Last backup" },
  { f: "legacy", label: "Legacy: what should happen to it", rows: 2 }, { f: "notes", label: "Notes (no passwords)", rows: 2 },
];

/* Sprint 10: food, experiments, opportunities */
LAYOUTS.restaurant = (ctx) => [
  { f: "name", label: "Place", focus: true, wide: true },
  { f: "status", label: "Status", opts: [["been", "Been"], ["want", "Want to try"]] },
  { f: "cuisine", label: "Cuisine", type: "suggest", opts: [...new Set(lib(ctx, "restaurant").map((r) => r.cuisine).filter(Boolean))] },
  { f: "city", label: "City", type: "suggest", opts: [...new Set(lib(ctx, "restaurant").map((r) => r.city).filter(Boolean))] }, { f: "area", label: "Neighbourhood" },
  { f: "rating", label: "Your rating (1–5)" }, { f: "price", label: "Price level (1–4)" }, { f: "favorite", label: "A favourite" },
  { f: "dishes", label: "Dishes worth ordering (commas)", rows: 1 },
  { f: "tripId", label: "Found on a trip", opts: [["", "—"], ...lib(ctx, "trip").map((t) => [t.id, t.name])] },
  { f: "url", label: "Link", wide: true }, { f: "notes", label: "Notes", rows: 2 },
];
LAYOUTS.cook = (ctx) => [
  { f: "dish", label: "What you cooked", focus: true, wide: true },
  { f: "date", label: "When" }, { f: "people", label: "For or with", opts: lib(ctx, "person").map((p) => [p.id, p.name]) },
  { f: "recipeId", label: "Recipe (from Nutrition)", opts: [["", "—"], ...((ctx.state.library?.recipes) || []).filter((r) => !r.archived).map((r) => [r.id, r.name || r.title || "Recipe"])] },
  { f: "again", label: "Would make again" }, { f: "skill", label: "A technique you practised" }, { f: "note", label: "Notes", rows: 2 },
];
LAYOUTS.experiment = () => [
  { f: "title", label: "Experiment", focus: true, wide: true, ph: "Walk after dinner for two weeks" },
  { f: "hypothesis", label: "What you think might happen", wide: true }, { f: "objective", label: "Why you're trying it", wide: true },
  { f: "start", label: "Start" }, { f: "end", label: "End" }, { f: "baselineDays", label: "Compare with the days before", unit: "days" },
  { f: "status", label: "Status", opts: [["planned", "Planned"], ["running", "Running"], ["done", "Done"], ["stopped", "Stopped"]] },
  { f: "link", label: "Measure", opts: [["", "My own check-ins"], ["steps", "Steps (Health)"], ["sleep", "Sleep hours (Health)"], ["water", "Water (Health)"], ["reading", "Reading minutes (Mind)"], ["focus", "Focus minutes (Time)"], ["meditation", "Meditation minutes (Mind)"]] },
  { f: "metric", label: "What you check in (if your own)", ph: "Energy 1–5" }, { f: "unit", label: "Unit" },
  { f: "observations", label: "Observations", rows: 2 }, { f: "result", label: "Result, in your words", rows: 2 }, { f: "lessons", label: "Lessons", rows: 2 },
];
LAYOUTS.opportunity = () => [
  { f: "title", label: "What", focus: true, wide: true },
  { f: "type", label: "Kind", opts: [["travel", "Travel"], ["event", "Event"], ["learning", "Learning"], ["experience", "Experience"], ["purchase", "Purchase"], ["release", "Release"], ["project", "Project"], ["finance", "Finance"], ["social", "Social"], ["other", "Other"]] },
  { f: "url", label: "Where you found it (link)", wide: true }, { f: "source", label: "Source name" }, { f: "checkedOn", label: "Info checked on" },
  { f: "deadline", label: "Deadline" }, { f: "when", label: "When it happens" },
  { f: "estCost", label: "Estimated cost" }, { f: "currency", label: "Currency", ph: "USD" },
  { f: "why", label: "Why it caught your eye", wide: true },
  { f: "status", label: "Status", opts: [["saved", "Saved"], ["followup", "Follow up"], ["done", "Done"], ["dismissed", "Not for me"]] }, { f: "followUp", label: "Follow up on" },
  { f: "tags", label: "Tags" }, { f: "notes", label: "Notes", rows: 2 },
];
