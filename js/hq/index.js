/* ──────────────────────────────────────────────────────────────────────────
   Ash HQ: every department module, imported once so each registers its
   pages, actions and quick actions (registry.js). app.js imports this.
   ────────────────────────────────────────────────────────────────────────── */
import { R } from "./registry.js";
import "./overview.js";
import "./calendar.js";
import "./gcalview.js";
import "./tasksview.js";
import "./timeview.js";
import "./mindview.js";
import "./lifestyleview.js";
import "./travelview.js";
import "./resedit.js";
import "./tripplan.js";
import "./travelmore.js";
import "./travelplus.js"; // Sprint 10: trip suggestions, reference facts, options, emergency contacts
import "./wealthview.js";
import "./loansview.js";
import "./sharedview.js";
import "./portfolioview.js";
import "./wealthplus.js";
import "./goalsview.js";
import "./setupview.js";
import "./insightsview.js";
import "./automationview.js";
import "./inboxview.js";
import "./connectionsview.js";
import "./actioncenter.js";
import "./rulesview.js";
import "./docsview.js";
import "./searchview.js";
import "./askview.js";
import "./securityview.js";
import "./devicesview.js";
import "./authui.js";
import "./activateview.js";
import "./lifemapview.js";
import "./planview.js";
import "./captureview.js";
import "./briefingview.js";
import "./cashflowview.js";
import "./personalizeview.js";
import "./evedit.js"; // late: it wraps the event panels of calendar.js and gcalview.js
import "./autopilotview.js"; // Sprint 08: proposals, trusted changes, history
import "./connectcentre.js"; // Sprint 09: every outside account, honest statuses
import "./ecosystemview.js"; // Sprint 10: Ecosystem Bridge (Specular HQ, Entertainment OS)
import "./peopleview.js"; // Sprint 10: People 3.0
import "./knowledgeview.js"; // Sprint 10: Knowledge (notes, links, graph, quiz, study sessions)
import "./medicalview.js"; // Sprint 10: long-term health records
import "./wardrobeview.js"; // Sprint 10: wardrobe, outfits, wear log, hair
import "./homeplusview.js"; // Sprint 10: rooms and vehicles
import "./archiveview.js"; // Sprint 10: life archive
import "./goalsplus.js"; // Sprint 10: goal hierarchy, commitments, lessons
import "./hoursview.js"; // Sprint 10: 168 hours, planned vs recorded, heatmap
import "./decideview.js"; // Sprint 10: decision matrix, reflections
import "./studioview.js"; // Sprint 10: projects, collections, digital life
import "./foodlabview.js"; // Sprint 10: food, experiments, opportunities
import "./simulateview.js"; // Sprint 10: life simulator
import "./timemachineview.js"; // Sprint 10: Time Machine and review stories
import "./memoryview.js"; // Sprint 10: memory (recall by person, place, day, record)
import "./capturereview.js"; // Sprint 10: Capture 2.0 review sheet
import "./emergencyview.js"; // Sprint 11 A: Emergency Centre (Sprint 10 §30)
import "./modesview.js"; // Sprint 11 A: life modes (Sprint 10 §28)
import "./orchestrateview.js"; // Sprint 11 §4: the life orchestrator
import "./sopsview.js"; // Sprint 11 §7: personal procedures
import "./adminview.js"; // Sprint 11 §10, §14: cases and appointments
import "./placesview.js"; // Sprint 11 §9: the places library
import "./giftsview.js"; // Sprint 11 §13: gifts and shared experiences
import "./researchview.js"; // Sprint 11 §12: purchase research
import "./wealth4view.js"; // Sprint 11 §11: rewards & benefits, owed to you, year in review, card cycle
import "./analyticsview.js"; // Sprint 11 §6/§20: life analytics and saved reports
import "./activityview.js"; // Sprint 11 §18: the unified activity timeline
import "./dashview.js"; // Sprint 11 §19: dashboards (and the metric, timeline and projects widgets)
import "./customfieldsview.js"; // Sprint 11 §21: your own fields (page, editor block, save merger)
import "./mail2view.js"; // Sprint 11 §8: follow-ups and newsletters
import "./datahealthview.js"; // Sprint 11 §23: the Data Health Centre
import "./learnedview.js"; // Sprint 11 §15: what Ash has learned
import "./calplus.js"; // Sprint 08: plan tray, templates, suggestions, swipe
import "./command.js"; // Sprint 08: the Overview's command centre
import "./recprev.js"; // previews for the generic record form
import "./ios.js"; // Sprint 09: iPhone/iPad touches, Shortcuts actions, share target, camera, badge
import "./scanview.js"; // Sprint 12: scan a document (read on this device), review the fields, save
import "./weatherview.js"; // Sprint 12: weather for places you choose (Overview widget, trips, packing, Personalize)
import "./mapview.js"; // Sprint 12: the map (Travel → Map, a trip's Maps tab): a self-hosted outline, your places, no location
import "./radarview.js"; // Sprint 12: the Opportunity Radar reads RSS/Atom feeds you add; items are suggestions until saved
import "./friction.js"; // Sprint 12 §7: one-step starts for the everyday tasks the friction audit measured
import "./deploycheck.js"; // Sprint 12 §8: Deployment check (what the running server shows about itself)
import "./editors.js"; // last: routes the generic new/edit actions to the purpose-built editors

/* Quick actions that point at features Health already has. Department modules add their own. */
R.quick.push(
  { id: "log-day", label: "Log today", icon: "health", dept: "health", act: "log", words: "weight sleep food supplements" },
  { id: "log-food", label: "Log food", icon: "fork", dept: "health", act: "food-add", words: "meal diary eat" },
  { id: "log-water", label: "Water +250 ml", icon: "water", dept: "health", act: "water-add", data: { ml: "250" }, words: "drink hydration" },
  { id: "log-workout", label: "Log a workout", icon: "dumbbell", dept: "health", act: "workout-open", words: "exercise training gym" },
  { id: "groom", label: "Grooming routine", icon: "appearance", dept: "appearance", href: "#/grooming", words: "skincare routine" },
  { id: "read", label: "Start reading", icon: "book", dept: "mind", act: "read-start", href: "#/reading", words: "reading timer book" },
  { id: "journal", label: "Write in journal", icon: "journal", dept: "mind", href: "#/journal?new=free", words: "diary reflect write private" },
  { id: "meditate", label: "Meditate", icon: "lotus", dept: "mind", act: "med-open", words: "mindfulness breathe calm timer" },
  { id: "task", label: "Add a task", icon: "tasks", dept: "time", act: "hq-new", data: { kind: "task" }, words: "todo capture" },
  { id: "timer", label: "Start a timer", icon: "timer", dept: "time", act: "timer-open", words: "time log track stopwatch focus" },
  { id: "event", label: "Add an event", icon: "calendar", dept: "time", act: "hq-new", data: { kind: "event" }, words: "calendar meeting appointment" },
  { id: "shopping", label: "Shopping list", icon: "box", dept: "lifestyle", href: "#/supplies", words: "groceries buy supplies" },
  { id: "expense", label: "Record an expense", icon: "receipt", dept: "wealth", act: "hq-new", data: { kind: "txn", preset: JSON.stringify({ kind: "expense" }) }, words: "spend money transaction" },
);
