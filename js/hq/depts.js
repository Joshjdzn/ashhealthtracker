/* ──────────────────────────────────────────────────────────────────────────
   The departments of Ash HQ and the pages in each. One list drives the
   navigation (desktop rail, phone tab bar and sheet, the subsection strip),
   the command palette, page accents and breadcrumbs.

   Routes are hash pages (#/tasks). Health's long-standing routes are kept
   as they were (#/today, #/weight, #/grooming, #/reading…), so bookmarks,
   notification links and the Apple Health guide still land where they did.
   ────────────────────────────────────────────────────────────────────────── */

export const DEPARTMENTS = [
  {
    id: "overview", name: "Overview", icon: "hq", accent: "overview", home: "overview",
    blurb: "Your day at a glance",
    pages: [
      { id: "overview", label: "Today at HQ", icon: "hq" },
      { id: "briefing", label: "Briefing", icon: "brief" },
      { id: "orchestrate", label: "Orchestrator", icon: "network" }, // Sprint 11 §4: where departments meet, capacity, schedule proposals
      { id: "review", label: "Weekly review", icon: "review" },
      { id: "month", label: "Monthly review", icon: "calendar" },
      { id: "insights", label: "Insights", icon: "spark" },
      { id: "analytics", label: "Analytics", icon: "chart" }, // Sprint 11 §6: life analytics and saved reports
      { id: "timeline", label: "Timeline", icon: "timeline" }, // Sprint 11 §18: everything, across departments, in one line
      { id: "dashboards", label: "Dashboards", icon: "layout" }, // Sprint 11 §19: named boards of widgets beside the Overview
      { id: "learned", label: "What Ash has learned", icon: "sliders" }, // Sprint 11 §15: the Personalization Centre
      { id: "autopilot", label: "Autopilot", icon: "bolt", count: "apnav" },
      { id: "datahealth", label: "Data health", icon: "shield" }, // Sprint 11 §23
    ],
  },
  {
    id: "inbox", name: "Inbox", icon: "mail", accent: "inbox", home: "inbox",
    blurb: "All your email, sorted",
    pages: [
      { id: "inbox", label: "Inbox", icon: "inbox", count: "inboxnav" },
      { id: "mailfollow", label: "Follow-ups", icon: "timer" }, // Sprint 11 §8
      { id: "newsletters", label: "Newsletters", icon: "book" }, // Sprint 11 §8
      { id: "mailrules", label: "Rules & categories", icon: "sliders" },
    ],
  },
  {
    id: "health", name: "Health", icon: "health", accent: "health", home: "today",
    blurb: "Body, food, training, recovery",
    pages: [
      { id: "today", label: "Today", icon: "health" },
      { id: "weight", label: "Weight", icon: "scale" },
      { id: "forecast", label: "On track?", icon: "target" },
      { id: "nutrition", label: "Nutrition", icon: "fork" },
      { id: "fitness", label: "Fitness", icon: "dumbbell" },
      { id: "sleep", label: "Sleep", icon: "moon" },
      { id: "steps", label: "Steps", icon: "steps", count: "stepsnav" },
      { id: "hydration", label: "Hydration", icon: "water", count: "hydnav" },
      { id: "history", label: "History", icon: "history" },
      { id: "medical", label: "Medical records", icon: "steth" }, // Sprint 10: appointments, results, medications, vaccinations
    ],
  },
  {
    id: "appearance", name: "Appearance", icon: "appearance", accent: "appearance", home: "grooming",
    blurb: "Grooming, skincare, wardrobe",
    pages: [{ id: "grooming", label: "Routine", icon: "appearance", count: "groomnav" }, { id: "wardrobe", label: "Wardrobe", icon: "shirt" }], // Sprint 10: wardrobe, outfits, hair
  },
  {
    id: "time", name: "Time", icon: "time", accent: "time", home: "time",
    blurb: "Schedule, tasks, focus, leverage",
    pages: [
      { id: "time", label: "Dashboard", icon: "time" },
      { id: "calendar", label: "Calendar", icon: "calendar" },
      { id: "tasks", label: "Tasks", icon: "tasks", count: "tasknav" },
      { id: "tracking", label: "Time log", icon: "timer" },
      { id: "hours", label: "168 hours", icon: "grid" }, // Sprint 10: where the week went
      { id: "planning", label: "Plan & review", icon: "plan" },
      { id: "appointments", label: "Appointments", icon: "calendar" }, // Sprint 11 §14
      { id: "procedures", label: "Procedures", icon: "list" }, // Sprint 11 §7: personal SOPs
      { id: "leverage", label: "Leverage", icon: "leverage" },
    ],
  },
  {
    id: "mind", name: "Mind", icon: "mind", accent: "mind", home: "mind",
    blurb: "Reading, knowledge, learning, reflection",
    pages: [
      { id: "mind", label: "Dashboard", icon: "mind" },
      { id: "reading", label: "Reading", icon: "book", count: "readnav" },
      { id: "journal", label: "Journal", icon: "journal" },
      { id: "knowledge", label: "Knowledge", icon: "brain" },
      { id: "learning", label: "Study & review", icon: "bulb" },
      { id: "reflect", label: "Reflections", icon: "heart" }, // Sprint 10: moods, values, boundaries, lessons
      { id: "decisions", label: "Decisions", icon: "decision" },
      { id: "memory", label: "Memory", icon: "history" }, // Sprint 10: recall by person, place, day or record
      { id: "decision", label: "Decision", icon: "decision", hidden: true }, // one decision with its matrix
      { id: "kgraph", label: "Knowledge graph", icon: "network", hidden: true },
      { id: "note", label: "Note", icon: "file", hidden: true }, // one note (#/note?id=…)
    ],
  },
  {
    // Sprint 10: People 3.0. Records stay in Lifestyle's data group (exports, privacy); this is their home in the app.
    id: "people", name: "People", icon: "people", accent: "people", home: "people",
    blurb: "Relationships, conversations, plans",
    pages: [
      { id: "people", label: "People", icon: "people" },
      { id: "circles", label: "Circles & map", icon: "network" },
      { id: "social", label: "Plans & follow-ups", icon: "calendar", count: "socialnav" },
      { id: "gifts", label: "Gifts", icon: "gift" }, // Sprint 11 §13.2
      { id: "person", label: "Person", icon: "user", hidden: true }, // one person's workspace (#/person?id=…)
    ],
  },
  {
    id: "wealth", name: "Wealth", icon: "wealth", accent: "wealth", home: "wealth",
    blurb: "Accounts, spending, debts, plans",
    pages: [
      { id: "wealth", label: "Overview", icon: "wealth" },
      { id: "accounts", label: "Accounts", icon: "wallet" },
      { id: "transactions", label: "Transactions", icon: "receipt" },
      { id: "budget", label: "Budgets", icon: "pie" },
      { id: "portfolio", label: "Investments", icon: "trend" },
      { id: "subscriptions", label: "Subscriptions", icon: "repeat", count: "subnav" },
      { id: "bills", label: "Bills & payments", icon: "calendar" },
      { id: "loans", label: "Loans & debt", icon: "bank" },
      { id: "shared", label: "Shared expenses", icon: "handshake" },
      { id: "owed", label: "Owed to you", icon: "handshake" }, // Sprint 11 §11.5
      { id: "rewards", label: "Rewards & benefits", icon: "star" }, // Sprint 11 §11.2
      { id: "savings", label: "Savings goals", icon: "piggy" },
      { id: "networth", label: "Assets & liabilities", icon: "scale" },
      { id: "tax", label: "Tax records", icon: "file" },
      { id: "scenarios", label: "Planning", icon: "target" },
      { id: "reports", label: "Reports", icon: "spark" },
      { id: "annual", label: "Year in review", icon: "calendar" }, // Sprint 11 §11.6
      { id: "reconcile", label: "Reconcile", icon: "check", count: "recon" },
      { id: "cashflow", label: "Cash flow", icon: "trend", hidden: true },
    ],
  },
  {
    id: "travel", name: "Travel", icon: "travel", accent: "travel", home: "travel",
    blurb: "Trips, bookings, plans and memories",
    pages: [
      { id: "travel", label: "Dashboard", icon: "travel" },
      { id: "trips", label: "My trips", icon: "plane", count: "tripnav" },
      { id: "trip", label: "Trip", icon: "plane", hidden: true }, // one trip's workspace (#/trip?id=…)
      { id: "destinations", label: "Destinations", icon: "pin" },
      { id: "map", label: "Map", icon: "map" }, // Sprint 12: places and visited countries on a world map (mapview.js)
      { id: "travel-money", label: "Travel money", icon: "coins" },
      { id: "travel-kits", label: "Packing & prep", icon: "bag" },
      { id: "wallet", label: "Travel wallet", icon: "ticket" },
      { id: "travel-history", label: "History", icon: "map" },
    ],
  },
  {
    id: "lifestyle", name: "Lifestyle", icon: "lifestyle", accent: "lifestyle", home: "lifestyle",
    blurb: "Home, people, admin",
    pages: [
      { id: "lifestyle", label: "Dashboard", icon: "lifestyle" },
      { id: "home", label: "Home care", icon: "home", count: "homenav" },
      { id: "archive", label: "Life archive", icon: "timeline" }, // Sprint 10: experiences, trips, moments, milestones
      { id: "rooms", label: "Rooms", icon: "home" }, // Sprint 10: room by room
      { id: "vehicles", label: "Vehicles", icon: "car" },
      { id: "food", label: "Food", icon: "utensils" }, // Sprint 10: places, cooking, the week's menu
      { id: "places", label: "Places", icon: "pin" }, // Sprint 11 §9: the places library (Travel places + Food restaurants)
      { id: "radar", label: "Opportunities", icon: "bookmark" }, // Sprint 10: the opportunity radar
      { id: "collections", label: "Collections", icon: "gem" }, // Sprint 10
      { id: "digital", label: "Digital life", icon: "cloud" }, // Sprint 10
      { id: "supplies", label: "Supplies", icon: "box" },
      { id: "admin", label: "Admin & renewals", icon: "file" },
      { id: "emergency", label: "Emergency", icon: "siren" }, // Sprint 10 §30 (built in Sprint 11)
      { id: "cases", label: "Cases", icon: "list" }, // Sprint 11 §10: life administration cases
      { id: "documents", label: "Documents", icon: "file" },
      { id: "purchases", label: "Purchases", icon: "box" },
      { id: "research", label: "Research", icon: "search" }, // Sprint 11 §12: purchase research
    ],
  },
  {
    id: "goals", name: "Goals", icon: "goals", accent: "goals", home: "goals",
    blurb: "Objectives, habits, milestones",
    pages: [
      { id: "goals", label: "Goals", icon: "goals" },
      { id: "habits", label: "Habits", icon: "repeat" },
      { id: "goaltree", label: "Goal map", icon: "network" }, // Sprint 10: hierarchy, commitments, lessons
      { id: "projects", label: "Projects", icon: "layers" }, // Sprint 10: personal projects studio
      { id: "experiments", label: "Experiments", icon: "flask" }, // Sprint 10
      { id: "simulate", label: "Simulator", icon: "sliders" }, // Sprint 10: what-if scenarios (money and time)
      { id: "timemachine", label: "Time Machine", icon: "hourglass" }, // Sprint 10: any month, quarter or year
      { id: "story", label: "Reviews", icon: "review" }, // Sprint 10: monthly, quarterly and annual stories
      { id: "lifemap", label: "Life Map", icon: "map" },
      { id: "plan", label: "Year plan", icon: "target" },
      { id: "achievements", label: "Achievements", icon: "trophy", count: "achnav" },
    ],
  },
];

/** Pages outside the departments: reached from the rail's foot, the bell and the palette. */
export const GLOBAL_PAGES = [
  { id: "actions", label: "Action Center", icon: "check" },
  { id: "capture", label: "Captures", icon: "capture", count: "capnav" },
  { id: "search", label: "Search", icon: "search" },
  { id: "deploycheck", label: "Deployment check", icon: "shield" }, // Sprint 12 §8: what the running server shows about itself
  { id: "ask", label: "Ask Ash", icon: "spark" },
  { id: "notifications", label: "Notifications", icon: "bell" },
  { id: "personalize", label: "Personalize", icon: "layout" },
  { id: "setup", label: "Setup Center", icon: "sliders" },
  { id: "fields", label: "Your fields", icon: "sliders" }, // Sprint 11 §21: your own fields on any kind of record
  { id: "automation", label: "Automation", icon: "bolt" },
  { id: "rules", label: "Rules", icon: "bolt" },
  { id: "connect", label: "Connections Centre", icon: "link" },
  { id: "ecosystem", label: "Ecosystem (Specular HQ, Entertainment OS)", icon: "network" },
  { id: "activate", label: "Get connected", icon: "pulse" },
  { id: "connections", label: "Connections", icon: "link" },
  { id: "security", label: "Privacy & security", icon: "shield" },
  { id: "devices", label: "Devices & sessions", icon: "layout" },
  { id: "security-log", label: "Security activity", icon: "history" },
  { id: "settings", label: "Settings", icon: "gear" },
];

const BY_PAGE = new Map();
for (const d of DEPARTMENTS) for (const p of d.pages) BY_PAGE.set(p.id, { dept: d, page: p });
for (const p of GLOBAL_PAGES) BY_PAGE.set(p.id, { dept: null, page: p });

/** The department a page belongs to (null for Settings and Notifications). */
export const deptOf = (pageId) => BY_PAGE.get(pageId)?.dept || null;
export const pageInfo = (pageId) => BY_PAGE.get(pageId)?.page || null;
export const deptById = (id) => DEPARTMENTS.find((d) => d.id === id) || null;

/** Departments switched on in Settings (Overview and Health always are). */
export const visibleDepts = (hq) => DEPARTMENTS.filter((d) => hq?.departments?.[d.id] !== false);

/** Routes that moved: old links keep working. */
export const ALIASES = { "": "overview", hq: "overview", "health-calendar": "history", mail: "inbox", email: "inbox", investments: "portfolio", holdings: "portfolio" };
