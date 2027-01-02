/* ──────────────────────────────────────────────────────────────────────────
   Ash HQ records — the data model for every department added after Health.

   Each kind of record (a task, an event, a journal entry, a transaction…)
   is stored as an item in the existing `items` table (kind + id → JSON), so
   it rides the same API (PUT/DELETE /api/items/:kind/:id), the same
   backups, export, import and restore as foods and recipes. Nothing new to
   run or migrate: a kind is just a schema here.

   The schema is checked the same way in the browser and on the server
   (cleanRecord), so a malformed record can't be stored from either side.
   Every record carries:
     id, createdAt, updatedAt     persistent identity and timestamps
     archived                     kept, but out of the way
     source                       manual · import · external · template · connected (a bank connection)
   and whatever its kind adds. Facts are stored (a completion, a time entry,
   a balance on a date); anything worked out from them (due, overdue,
   totals, net worth) is calculated, never stored, so changing a goal or a
   schedule never rewrites history.

   Privacy groups (SENSITIVE) decide what may leave the server through the
   read-only backup link and the Google Sheet copy: journals, finances,
   relationships and travel stay home unless you switch them on.
   ────────────────────────────────────────────────────────────────────────── */

import { looksSecret } from "./secretscan.js";
import { MODES } from "./modes.js";
import { cleanDashboards } from "./dashboards.js";
import { cleanCustom, cleanFieldDefs, NO_CUSTOM } from "./customfields.js";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DT_RE = /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/;
const ID_RE = /^[\w-]{1,60}$/;

/* ── field types ───────────────────────────────────────────────────────── */

const str = (v, max) => (typeof v === "string" ? v.replace(/\u0000/g, "").trim().slice(0, max) : "");
const num = (v, f) => {
  if (v === "" || v == null || typeof v === "boolean") return undefined;
  const n = Number(v);
  if (!Number.isFinite(n)) return undefined;
  if (f.min != null && n < f.min) return undefined;
  if (f.max != null && n > f.max) return undefined;
  const d = f.dp ?? (f.type === "int" ? 0 : 2);
  return Math.round(n * 10 ** d) / 10 ** d;
};

/** Clean one value by its field definition; undefined = leave it out. */
function cleanField(f, v) {
  switch (f.type) {
    case "text": {
      // a pattern, when given, must match the whole value as typed: checked before any trimming to length, so a
      // too-long value is refused rather than cut (a cut policy number would keep its first digits, a cut photo breaks)
      if (f.pattern) { const whole = str(v, Infinity); return whole && whole.length <= (f.max || 200) && f.pattern.test(whole) ? whole : undefined; }
      const s = str(v, f.max || 200); return s || undefined;
    }
    case "textarea": { const s = typeof v === "string" ? v.replace(/\u0000/g, "").slice(0, f.max || 20000) : ""; return s.trim() ? s : undefined; }
    case "int": case "num": case "money": return num(v, f);
    case "bool": return v === true ? true : undefined;
    case "date": return typeof v === "string" && DATE_RE.test(v) ? v : undefined;
    case "time": return typeof v === "string" && TIME_RE.test(v) ? v : undefined;
    case "instant": return typeof v === "string" && v.length <= 40 && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : undefined;
    case "datetime": return typeof v === "string" && DT_RE.test(v) ? v : undefined;
    case "choice": return f.options.includes(v) ? v : f.default;
    case "ref": return typeof v === "string" && ID_RE.test(v) ? v : undefined;
    case "refs": { // several records by id (a trip's people): valid ids only, each once
      const out = [...new Set((Array.isArray(v) ? v : []).filter((x) => typeof x === "string" && ID_RE.test(x)))].slice(0, f.maxItems || 50);
      return out.length ? out : undefined;
    }
    case "url": { const s = str(v, 500); return /^https?:\/\/\S+$/i.test(s) ? s : undefined; }
    case "tags": {
      const list = (Array.isArray(v) ? v : typeof v === "string" ? v.split(",") : []).map((t) => str(t, 40).toLowerCase()).filter(Boolean);
      const out = [...new Set(list)].slice(0, f.maxItems || 20);
      return out.length ? out : undefined;
    }
    case "dates": {
      const out = [...new Set((Array.isArray(v) ? v : []).filter((x) => typeof x === "string" && DATE_RE.test(x)))].sort().slice(-(f.maxItems || 1000));
      return out.length ? out : undefined;
    }
    case "strings": {
      const out = (Array.isArray(v) ? v : []).map((x) => str(x, f.max || 200)).filter(Boolean).slice(0, f.maxItems || 50);
      return out.length ? out : undefined;
    }
    case "list": {
      const out = [];
      for (const row of Array.isArray(v) ? v.slice(0, f.maxItems || 100) : []) {
        if (!row || typeof row !== "object") continue;
        const r = cleanShape(f.of, row);
        if (!r) continue;
        r.id = typeof row.id === "string" && ID_RE.test(row.id) ? row.id : newId("i");
        out.push(r);
      }
      return out.length ? out : undefined;
    }
    case "recur": return cleanRecur(v);
    case "json": { // a small object of plain values (a history entry's old values)
      if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
      const o = {};
      for (const [k, x] of Object.entries(v).slice(0, 40)) if (/^[\w]{1,40}$/.test(k) && (x === null || ["string", "number", "boolean"].includes(typeof x))) o[k] = typeof x === "string" ? x.slice(0, 200) : x;
      return Object.keys(o).length && JSON.stringify(o).length <= (f.max || 2000) ? o : undefined;
    }
    case "obj": { // a small nested object by its own field map (an expense's split)
      if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
      const r = cleanShape(f.of, v);
      return r && Object.keys(r).length ? r : undefined;
    }
    case "map": { // { key: number } — e.g. a habit's log, a budget's amounts
      if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
      const out = {};
      for (const [k, x] of Object.entries(v).slice(0, f.maxItems || 2000)) {
        if (f.keys === "date" && !DATE_RE.test(k)) continue;
        if (f.keys !== "date" && !/^[\w .&/-]{1,60}$/.test(k)) continue;
        const n = num(x, f.value || {});
        if (n !== undefined) out[k] = n;
      }
      return Object.keys(out).length ? out : undefined;
    }
    default: return undefined;
  }
}

/** A sub-object by a field map (required fields must survive). */
function cleanShape(fields, raw) {
  const out = {};
  for (const [k, f] of Object.entries(fields)) {
    const v = cleanField(f, raw[k]);
    if (v !== undefined) out[k] = v;
    else if (f.required) return null;
  }
  return out;
}

/* ── recurrence rules (see recur.js for what they mean) ────────────────── */

export const RECUR_FREQS = ["daily", "weekdays", "weekly", "monthly", "yearly", "every", "months"];
export function cleanRecur(v) {
  if (!v || typeof v !== "object" || !RECUR_FREQS.includes(v.freq)) return undefined;
  const r = { freq: v.freq };
  const n = Math.round(Number(v.interval));
  if (Number.isFinite(n) && n >= 1 && n <= 366) r.interval = n;
  if (Array.isArray(v.days)) { const d = [...new Set(v.days.map(Number).filter((x) => Number.isInteger(x) && x >= 0 && x <= 6))].sort(); if (d.length) r.days = d; }
  if (Array.isArray(v.months)) { const m = [...new Set(v.months.map(Number).filter((x) => Number.isInteger(x) && x >= 1 && x <= 12))].sort((a, b) => a - b); if (m.length) r.months = m; }
  const dom = Math.round(Number(v.day));
  if (Number.isFinite(dom) && dom >= 1 && dom <= 31) r.day = dom;
  if (typeof v.until === "string" && DATE_RE.test(v.until)) r.until = v.until;
  const c = Math.round(Number(v.count));
  if (Number.isFinite(c) && c >= 1 && c <= 1000) r.count = c;
  if (Array.isArray(v.skip)) { const s = v.skip.filter((x) => typeof x === "string" && DATE_RE.test(x)).slice(-200); if (s.length) r.skip = s; }
  if (v.after === true) r.after = true; // "every N days after it's done" (routines) rather than on a fixed grid
  return r;
}

/* ── the kinds ─────────────────────────────────────────────────────────── */

const t = (max = 200, extra = {}) => ({ type: "text", max, ...extra });
const ta = (max = 20000) => ({ type: "textarea", max });
const ch = (options, def) => ({ type: "choice", options, default: def ?? options[0] });
const money = (extra = {}) => ({ type: "money", min: -1e12, max: 1e12, ...extra });
const pos = (max = 1e9, extra = {}) => ({ type: "num", min: 0, max, ...extra });
/** The areas of a life (goals, the Life Map, the year plan). dept: whose accent colour; page: where it lives in Ash HQ. */
export const GOAL_AREAS = [
  { id: "health", name: "Health", dept: "health", page: "today" }, { id: "fitness", name: "Fitness", dept: "health", page: "fitness" },
  { id: "appearance", name: "Appearance", dept: "appearance", page: "grooming" }, { id: "mind", name: "Personal development", dept: "mind", page: "journal" },
  { id: "learning", name: "Learning", dept: "mind", page: "reading" }, { id: "relationships", name: "Relationships", dept: "lifestyle", page: "people" },
  { id: "family", name: "Family", dept: "lifestyle", page: "people" }, { id: "wealth", name: "Wealth", dept: "wealth", page: "wealth" },
  { id: "business", name: "Business", dept: "wealth", page: "business" }, { id: "time", name: "Time & work", dept: "time", page: "tasks" },
  { id: "travel", name: "Travel", dept: "lifestyle", page: "travel" }, { id: "lifestyle", name: "Home & lifestyle", dept: "lifestyle", page: "home" },
  { id: "recreation", name: "Recreation", dept: "lifestyle", page: "lifestyle" }, { id: "personal", name: "Personal", dept: "goals", page: "goals" },
  { id: "professional", name: "Professional", dept: "goals", page: "goals" },
];
const D = { type: "date" }, T = { type: "time" }, DT = { type: "datetime" }, B = { type: "bool" }, REF = { type: "ref" };

export const PRIORITIES = ["none", "low", "medium", "high", "urgent"];

export const KINDS = {
  /* ── Time ── */
  task: {
    label: "Task", dept: "time",
    fields: {
      title: t(300, { required: true }), notes: ta(8000),
      type: ch(["task", "idea"]), // ideas aren't actions: they never go overdue
      status: ch(["open", "done", "cancelled"]),
      priority: ch(PRIORITIES), category: t(40), tags: { type: "tags" },
      due: D, dueTime: T, remindAt: DT,
      estimateMin: { type: "int", min: 1, max: 1440 },
      scheduledFor: DT, scheduledMin: { type: "int", min: 5, max: 1440 },
      recur: { type: "recur" },
      subtasks: { type: "list", of: { title: t(200, { required: true }), done: B } },
      completedAt: { type: "instant" },
      goalId: REF, tripId: REF,
      // leverage: how this task could be handled with less of you
      leverage: ch(["", "delegate", "automate", "eliminate", "simplify", "batch"], ""),
      private: B, // treated like a private decision: kept off-site, out of alerts and search
      fromMail: t(120), // the email conversation it was made from (no duplicates from the same email)
    },
  },
  event: {
    label: "Event", dept: "time",
    fields: {
      title: t(300, { required: true }), notes: ta(8000), location: t(300),
      allDay: B, start: D, startTime: T, end: D, endTime: T, tz: t(60),
      category: t(40), color: t(20), recur: { type: "recur" },
      remind: { type: "int", min: 0, max: 40320 }, // minutes before; none = no reminder
      status: ch(["confirmed", "tentative", "cancelled"]),
      extId: t(300), feed: t(60), // where an imported event came from
      sub: t(10), // a calendar subscription's id: the event is read-only (server/calfeeds.mjs)
      of: REF, ofDate: D, // one occurrence of a repeating event, changed on its own: the series and the date it replaces
      private: B,
      // a connected Google calendar: "connection|calendar|event", its version, guests and links (server/gcal.mjs)
      gcal: t(400), etag: t(200), organizer: t(200), video: t(500), link: t(500),
      ical: t(300), // Google's iCalUID: the same event read through an ICS subscription is recognised and shown once
      attendees: { type: "list", maxItems: 100, of: { email: t(200, { required: true }), name: t(120), status: ch(["needsAction", "accepted", "declined", "tentative"]), optional: B, self: B } },
      fromMail: t(120), // the email conversation it was made from (no duplicates from the same email)
      transparent: B, // shows as free (Google "transparency"), so it never blocks a time
      prepFor: t(80), // a preparation block made for this meeting (one per meeting)
    },
    required: ["start"],
  },
  timeentry: {
    label: "Time entry", dept: "time",
    fields: {
      start: { type: "instant", required: true }, end: { type: "instant" },
      category: t(40), project: t(80), note: t(500),
      focus: B, isBreak: B, taskId: REF, eventId: REF,
      from: ch(["", "timer", "manual", "event"], ""), // how it was recorded: a timer, by hand, or confirmed from a calendar event
    },
  },
  plan: {
    // one per day ("d-2026-12-29") or week ("w-2026-12-28"): priorities, exceptions, the review
    label: "Plan", dept: "time",
    fields: {
      date: { ...D, required: true }, scope: ch(["day", "week"]),
      priorities: { type: "list", maxItems: 10, of: { title: t(200, { required: true }), done: B, taskId: REF } },
      off: ch(["", "travel", "holiday", "rest", "sick", "other"], ""), offNote: t(200),
      template: t(60),
      wentWell: ta(4000), improve: ta(4000), notes: ta(8000), reviewedAt: { type: "instant" },
    },
  },
  leverage: {
    label: "Leverage opportunity", dept: "time",
    fields: {
      name: t(200, { required: true }), notes: ta(4000),
      type: ch(["delegate", "automate", "eliminate", "simplify", "batch"]),
      oneTime: B,
      perWeek: pos(100, { dp: 2 }), minutes: pos(10000, { dp: 0 }), // how often and how long each time
      owner: t(100), delegate: t(100), costMonthly: pos(1e7), costOnce: pos(1e8),
      importance: ch(["low", "medium", "high"], "medium"), strategic: ch(["low", "medium", "high"], "medium"),
      involvement: ch(["required", "partial", "none"], "partial"),
      status: ch(["idea", "evaluating", "in-progress", "done", "kept"]),
      category: t(40),
    },
  },

  /* ── Mind ── */
  journal: {
    label: "Journal entry", dept: "mind", sensitive: "journal",
    fields: {
      date: { ...D, required: true }, mode: ch(["free", "morning", "evening", "template"]), template: t(60), // a template's name, kept with the entry
      title: t(200), body: ta(100000),
      answers: { type: "list", maxItems: 20, of: { prompt: t(300, { required: true }), answer: ta(20000) } },
      tags: { type: "tags" }, mood: t(40), draft: B,
    },
  },
  mindful: {
    label: "Mindfulness session", dept: "mind",
    fields: { date: { ...D, required: true }, at: T, minutes: { type: "num", min: 0.5, max: 600, dp: 1, required: true }, kind: ch(["meditation", "breathing", "body scan", "walk", "other"]), note: t(1000) },
  },
  topic: {
    label: "Learning topic", dept: "mind",
    fields: {
      name: t(120, { required: true }), kind: ch(["topic", "course", "skill", "project", "lecture", "research"]), status: ch(["active", "paused", "done", "someday"]), description: ta(4000), progress: { type: "int", min: 0, max: 100 }, url: { type: "url" }, objective: t(300), goalId: REF,
      /* Sprint 10: a learning plan with steps, how confident you feel (your own rating, never graded), when to revisit */
      steps: { type: "list", maxItems: 60, of: { title: t(200, { required: true }), done: B, due: D } },
      confidence: { type: "int", min: 0, max: 100 }, revisitOn: D, color: t(20),
    },
  },
  note: {
    label: "Note", dept: "mind",
    fields: {
      title: t(300, { required: true }), body: ta(40000),
      kind: ch(["note", "takeaway", "question", "resource", "idea", "insight", "concept", "vocabulary", "belief", "article", "book", "course", "podcast", "video", "link", "research", "card"]),
      topicId: REF, bookId: REF, url: { type: "url" }, tags: { type: "tags" },
      review: B, due: D, interval: { type: "int", min: 0, max: 3650 }, ease: { type: "num", min: 1.3, max: 3, dp: 2 }, reps: { type: "int", min: 0, max: 10000 },
      private: B,
      /* Sprint 10: the second brain */
      summary: ta(4000), author: t(200), cite: t(300), // where it came from (a citation you wrote; "source" is every record's provenance)
      related: { type: "refs", maxItems: 40 }, // notes it connects to (backlinks are worked out, not stored)
      collection: t(80), // a named collection ("Stoicism reading", "Thesis sources")
      confidence: { type: "int", min: 0, max: 100 }, // how well you know it (yours; for cards and concepts)
      stance: ta(4000), // for beliefs and viewpoints: where you stand now; earlier stances stay in its history
      aiDraft: B, // text drafted by Ask Ash (when you used it) is marked, so sourced knowledge stays apart from suggestions
    },
  },
  study: {
    // one study session: what, how long, how it felt (your words); sessions add up to progress by subject
    label: "Study session", dept: "mind",
    fields: { date: { ...D, required: true }, minutes: { type: "int", min: 1, max: 1440 }, topicId: REF, what: t(300), notes: ta(4000), confidence: { type: "int", min: 0, max: 100 } },
    required: ["date"],
  },
  /* ── Sprint 10: personal projects (business work stays in Specular HQ) ── */
  project: {
    label: "Project", dept: "goals",
    fields: {
      title: t(200, { required: true }), kind: ch(["personal", "creative", "side", "home", "learning", "other"]),
      status: ch(["idea", "planned", "active", "paused", "done", "dropped"], "idea"), start: D, target: D, doneOn: D,
      budget: money(), currency: t(3), goalId: REF, tags: { type: "tags" }, notes: ta(8000),
      milestones: { type: "list", maxItems: 60, of: { title: t(200, { required: true }), due: D, done: B, doneOn: D } },
      checklist: { type: "list", maxItems: 200, of: { text: t(200, { required: true }), done: B } },
      costs: { type: "list", maxItems: 500, of: { date: { ...D, required: true }, amount: money({ required: true }), note: t(200) } },
      resources: { type: "list", maxItems: 60, of: { title: t(200, { required: true }), url: { type: "url" } } },
      dependsOn: { type: "strings", max: 60, maxItems: 10 },
    },
  },
  /* ── Sprint 10: collections. Estimated values are labelled with where they came from and when. ── */
  collection: {
    label: "Collection", dept: "lifestyle",
    fields: { name: t(120, { required: true }), type: ch(["books", "fragrances", "watches", "clothing", "electronics", "collectibles", "games", "memorabilia", "art", "other"]), fields: { type: "strings", max: 40, maxItems: 12 }, notes: t(1000) },
  },
  collectible: {
    label: "Collection item", dept: "lifestyle", sensitive: "finance",
    fields: {
      collectionId: REF, name: t(200, { required: true }), status: ch(["owned", "wishlist", "sold", "gifted", "lost"]),
      acquired: D, price: pos(1e9), currency: t(3), condition: t(60), location: t(80),
      value: pos(1e9), valueSource: t(160), valueDate: D, // an estimate: where it came from and when
      attrs: { type: "list", maxItems: 20, of: { k: t(40, { required: true }), v: t(200) } },
      photo: t(70000, { pattern: /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/ }),
      docIds: { type: "refs", maxItems: 10 }, purchaseId: REF, notes: t(2000), tags: { type: "tags" },
    },
  },
  /* ── Sprint 10: digital life. References only: never a password, recovery code or seed phrase. ── */
  digital: {
    label: "Digital account or device", dept: "lifestyle", noSecrets: true, // cleanRecord refuses text that looks like a secret
    fields: {
      name: t(160, { required: true }), kind: ch(["account", "software", "device", "domain", "license", "service", "asset"]),
      provider: t(120), url: { type: "url" }, owner: t(80),
      secretIn: ch(["", "password manager", "hardware key", "written at home", "other"], ""), pmEntry: t(120), // where the secret lives: a reference, never the secret
      twofa: ch(["unknown", "app", "key", "sms", "none"]), recovery: ch(["unknown", "set", "missing"]),
      renews: D, cost: pos(1e7), currency: t(3), billId: REF, warrantyUntil: D, serial4: t(4),
      backupEvery: { type: "int", min: 1, max: 3650 }, lastBackup: D,
      legacy: ta(2000), // what should happen to it, for whoever handles your affairs
      notes: t(2000),
    },
  },
  /* ── Sprint 10: food and cooking (not about calories). Recipes stay in Health's recipe library; this links to them. ── */
  restaurant: {
    label: "Restaurant", dept: "lifestyle",
    fields: {
      name: t(160, { required: true }), cuisine: t(60), area: t(120), city: t(80), status: ch(["been", "want"]), favorite: B, rating: { type: "int", min: 1, max: 5 },
      price: { type: "int", min: 1, max: 4 }, dishes: { type: "strings", max: 100, maxItems: 20 }, url: { type: "url" }, tripId: REF, notes: t(2000), tags: { type: "tags" },
      visits: { type: "list", maxItems: 300, of: { date: { ...D, required: true }, people: { type: "refs", maxItems: 20 }, note: t(300), cost: pos(1e6), currency: t(3) } },
    },
  },
  cook: {
    label: "Cooked", dept: "lifestyle",
    fields: { date: { ...D, required: true }, dish: t(160, { required: true }), recipeId: REF, people: { type: "refs", maxItems: 20 }, note: t(500), again: B, skill: t(80) },
    required: ["date", "dish"],
  },
  menu: {
    label: "Weekly menu", dept: "lifestyle",
    fields: { week: { ...D, required: true }, days: { type: "list", maxItems: 30, of: { date: { ...D, required: true }, slot: ch(["breakfast", "lunch", "dinner", "other"]), dish: t(160, { required: true }), recipeId: REF, ingredients: { type: "strings", max: 80, maxItems: 30 } } }, notes: t(1000) },
    required: ["week"],
  },
  /* ── Sprint 10: experiments. Observations, never causation; nothing unsafe. ── */
  experiment: {
    label: "Experiment", dept: "goals",
    fields: {
      title: t(200, { required: true }), objective: t(500), hypothesis: t(500), start: D, end: D, status: ch(["planned", "running", "done", "stopped"]),
      metric: t(60), link: t(40), unit: t(20), baselineDays: { type: "int", min: 3, max: 90 }, higherIs: ch(["", "better", "worse"], ""),
      checkins: { type: "list", maxItems: 400, of: { date: { ...D, required: true }, value: { type: "num", min: -1e9, max: 1e9, dp: 2 }, note: t(300) } },
      observations: ta(4000), result: ta(4000), lessons: ta(4000),
    },
  },
  /* ── Sprint 10: the opportunity radar. Things you saved from real sources; checked dates make old info visible. ── */
  opportunity: {
    label: "Opportunity", dept: "overview",
    fields: {
      title: t(200, { required: true }), type: ch(["travel", "event", "learning", "experience", "purchase", "release", "project", "finance", "social", "other"]),
      url: { type: "url" }, site: t(160), why: t(500), deadline: D, when: D, estCost: pos(1e9), currency: t(3), // site: where you found it ("source" is every record's provenance)
      status: ch(["saved", "followup", "done", "dismissed"]), followUp: D, checkedOn: D, tags: { type: "tags" }, notes: t(1000),
      origin: t(80), // the suggestion it came from ("exp:<id>", "rel:<id>"…), so it isn't suggested again
    },
  },
  /* ── Sprint 11 §10: life administration cases (lifeadmin.js). Nothing is ever submitted for you. ── */
  admincase: {
    label: "Admin case", dept: "lifestyle", sensitive: "documents", // correspondence, references and amounts: kept off-site unless allowed
    fields: {
      title: t(200, { required: true }), category: ch(["return", "refund", "support", "claim", "dispute", "application", "government", "renewal", "warranty", "response", "delivery", "request", "account", "contract", "other"]),
      status: ch(["open", "waiting", "followup", "resolved", "closed"]), priority: ch(["normal", "high", "low"]),
      org: t(160), contacts: { type: "strings", max: 160, maxItems: 10 }, ref: t(80),
      submitted: D, deadline: D, expectedBy: D, followUp: D,
      amount: money(), currency: t(3), amountKind: ch(["", "claimed", "expected", "disputed", "refunded"], ""),
      correspondence: { type: "list", maxItems: 200, of: { date: { ...D, required: true }, dir: ch(["out", "in"]), via: ch(["email", "phone", "letter", "portal", "chat", "in person"]), summary: t(500, { required: true }), threadId: t(120) } },
      docIds: { type: "refs", maxItems: 20 }, notes: ta(8000), resolution: ta(4000), outcome: ch(["", "won", "partial", "lost", "withdrawn"], ""), resolvedOn: D,
      purchaseId: REF, txnId: REF, fromMail: t(120),
    },
  },
  /* ── Sprint 11 §14: appointments beyond the medical ones (those stay kind `appointment`, medical group) ── */
  appt: {
    label: "Appointment", dept: "time",
    fields: {
      title: t(200, { required: true }), category: ch(["haircut", "service", "business", "vehicle", "government", "financial", "consultation", "reservation", "other"]),
      date: { ...D, required: true }, time: T, endTime: T, location: t(300), provider: t(160), personId: REF, phone: t(40),
      prep: { type: "list", maxItems: 40, of: { text: t(200, { required: true }), done: B } }, docs: { type: "strings", max: 80, maxItems: 10 }, docIds: { type: "refs", maxItems: 10 },
      cost: pos(1e7), currency: t(3), travelMin: { type: "int", min: 0, max: 600 }, notes: ta(4000),
      status: ch(["booked", "done", "cancelled", "missed"]), outcome: ta(4000), followUp: D, eventId: REF, assetId: REF,
    },
    required: ["title", "date"],
  },
  /* ── Sprint 11 §7: personal procedures (SOPs) and their runs (sops.js). Steps are things you do; nothing external. ── */
  sop: {
    label: "Procedure", dept: "time",
    fields: {
      title: t(160, { required: true }), category: ch(["travel", "finance", "health", "home", "admin", "people", "goals", "other"]), description: t(1000),
      anchor: t(60), tpl: t(40), // the built-in template it began from
      stages: { type: "strings", max: 60, maxItems: 10 },
      steps: { type: "list", maxItems: 80, of: { title: t(200, { required: true }), stage: { type: "int", min: 0, max: 9 }, offset: { type: "int", min: -730, max: 730 }, minutes: { type: "int", min: 0, max: 1440 }, optional: B, when: t(40), needs: { type: "strings", max: 20, maxItems: 10 }, docs: { type: "strings", max: 80, maxItems: 10 } } },
      criteria: t(500),
    },
  },
  soprun: {
    label: "Procedure run", dept: "time",
    fields: {
      title: t(160, { required: true }), sopId: REF, tpl: t(40), anchor: D, anchorLabel: t(60), status: ch(["active", "paused", "done", "cancelled"]), started: D, completed: D,
      conditions: { type: "strings", max: 40, maxItems: 10 }, notes: t(2000),
      steps: { type: "list", maxItems: 80, of: { stepId: t(20), title: t(200, { required: true }), stage: t(60), due: D, minutes: { type: "int", min: 0, max: 1440 }, optional: B, needs: { type: "strings", max: 20, maxItems: 10 }, docs: { type: "strings", max: 80, maxItems: 10 }, docIds: { type: "refs", maxItems: 10 }, done: B, doneOn: D, skipped: B, skipWhy: t(120), note: t(500) } },
    },
  },
  /* ── Sprint 10 §30 (built in Sprint 11): the Emergency Centre. One record; medical group, because it can hold medical facts. ── */
  emergency: {
    label: "Emergency information", dept: "lifestyle", sensitive: "medical",
    fields: {
      contacts: { type: "list", maxItems: 12, of: { personId: REF, name: t(120), relation: t(60), phone: t(40), email: t(200), note: t(200), primary: B } },
      medical: { type: "obj", of: { blood: t(8), allergies: t(500), conditions: t(500), medicationIds: { type: "refs", maxItems: 30 }, medsNote: t(500), donor: ch(["", "yes", "no"], ""), providerId: REF, notes: t(1000) } },
      insurance: { type: "list", maxItems: 12, of: { kind: ch(["health", "travel", "car", "home", "life", "other"]), insurer: t(120), policy4: t(4, { pattern: /^\d{0,4}$/ }), phone: t(40), docId: REF, note: t(200) } }, // last four digits only
      vehicle: { type: "obj", of: { provider: t(120), phone: t(40), member4: t(4, { pattern: /^\d{0,4}$/ }), assetId: REF, note: t(300) } },
      docs: { type: "list", maxItems: 20, of: { docId: REF, where: t(200) } }, // which documents and where the originals are kept
      instructions: ta(4000),
      checklist: { type: "list", maxItems: 40, of: { text: t(200, { required: true }), done: B } },
    },
  },
  /* ── Sprint 10: life simulator scenarios (Goals). Every number is your assumption; results are calculated, never stored. ── */
  scenario: {
    label: "Scenario", dept: "goals", sensitive: "finance",
    fields: {
      name: t(80, { required: true }), notes: t(1000), years: { type: "int", min: 1, max: 60 },
      startCash: money(), startInvested: money(), income: pos(1e8), raisePct: { type: "num", min: -20, max: 50, dp: 1 },
      spending: pos(1e8), housing: pos(1e8), travel: pos(1e9), contribution: pos(1e8),
      debt: pos(1e10), debtRatePct: { type: "num", min: 0, max: 60, dp: 2 }, debtPayment: pos(1e8),
      returnPct: { type: "num", min: -20, max: 30, dp: 1 }, cashPct: { type: "num", min: 0, max: 20, dp: 1 }, inflationPct: { type: "num", min: -5, max: 30, dp: 1 },
      sleep: { type: "num", min: 0, max: 14, dp: 1 }, workHours: pos(120), commute: pos(60), care: pos(80), exercise: pos(40), projects: pos(80), learning: pos(80), social: pos(80),
      spread: { type: "obj", of: { upReturn: pos(20), downReturn: pos(20), upInflation: pos(10), downInflation: pos(10), upRaise: pos(20), downRaise: pos(20), downSpend: pos(50) } },
      events: { type: "list", maxItems: 40, of: { label: t(80, { required: true }), year: { type: "int", min: 0, max: 60 }, amount: money({ required: true }), every: { type: "int", min: 0, max: 60 } } },
      goals: { type: "list", maxItems: 20, of: { goalId: REF, title: t(200, { required: true }), hours: pos(80), cost: pos(1e10), year: { type: "int", min: 0, max: 60 } } },
      basis: { type: "json", max: 2000 }, // where the starting numbers came from when you began from your records
    },
  },
  /* ── Sprint 10: a saved monthly, quarterly or annual review, with the numbers frozen when it was written. Never scored. ── */
  retro: {
    label: "Review", dept: "goals", sensitive: "journal",
    fields: {
      period: t(10, { required: true }), kind: ch(["month", "quarter", "year"]), title: t(200),
      wins: ta(8000), hard: ta(8000), lessons: ta(8000), next: ta(8000),
      snapshot: { type: "json", max: 4000 }, // { at, period, n: { section: count }, money } at the time it was saved
    },
  },
  /* ── Sprint 10: values, boundaries and lessons (Mind). Your words; never scored. ── */
  principle: {
    label: "Value, boundary or lesson", dept: "mind", sensitive: "private",
    fields: { kind: ch(["value", "boundary", "lesson", "rule"]), text: t(300, { required: true }), why: ta(4000), date: D, from: t(160), tags: { type: "tags" } },
  },
  /* ── Sprint 10: wardrobe (Appearance). Cost per wear comes from wears you record; nothing is scored. ── */
  garment: {
    label: "Wardrobe piece", dept: "appearance",
    fields: {
      name: t(160, { required: true }), category: ch(["top", "bottom", "dress", "outerwear", "shoes", "accessory", "watch", "jewelry", "bag", "other"]),
      brand: t(80), size: t(30), colors: { type: "tags" }, material: t(80), purchased: D, price: pos(1e8), currency: t(3),
      condition: ch(["good", "new", "worn", "needs repair"]), seasons: { type: "strings", max: 20, maxItems: 4 }, occasions: { type: "strings", max: 40, maxItems: 12 },
      status: ch(["owned", "wishlist", "donated", "sold", "lost"]), link: { type: "url" }, notes: t(1000),
      photo: t(70000, { pattern: /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/ }), // a small picture made on this device
    },
  },
  outfit: {
    label: "Outfit", dept: "appearance",
    fields: { name: t(160, { required: true }), items: { type: "refs", maxItems: 20 }, occasions: { type: "strings", max: 40, maxItems: 12 }, seasons: { type: "strings", max: 20, maxItems: 4 }, favorite: B, notes: t(1000) },
  },
  wear: {
    label: "Worn", dept: "appearance",
    fields: { date: { ...D, required: true }, outfitId: REF, items: { type: "refs", maxItems: 20 }, occasion: t(80), note: t(300), tripId: REF },
    required: ["date"],
  },
  look: {
    label: "Haircut or appointment", dept: "appearance",
    fields: { date: { ...D, required: true }, kind: ch(["haircut", "color", "style", "beard", "nails", "brows", "other"]), where: t(120), who: t(80), cost: pos(1e6), currency: t(3), note: ta(2000) },
    required: ["date"],
  },
  /* ── Sprint 10: long-term health records (privacy group "medical": off-site copies only when allowed; never sent
     to Ask Ash or a linked app). Values are kept exactly as written; nothing here is interpreted. ── */
  provider: {
    label: "Care provider", dept: "health", sensitive: "medical",
    fields: { name: t(160, { required: true }), type: ch(["doctor", "dentist", "optometrist", "specialist", "therapist", "pharmacy", "clinic", "other"]), specialty: t(120), phone: t(40), address: t(300), portal: { type: "url" }, notes: ta(2000) },
  },
  appointment: {
    label: "Appointment", dept: "health", sensitive: "medical",
    fields: { date: { ...D, required: true }, time: T, providerId: REF, type: ch(["checkup", "dental", "vision", "specialist", "lab", "therapy", "vaccination", "procedure", "other"]), reason: t(300), status: ch(["planned", "done", "cancelled"]), notes: ta(4000), followUp: D, docIds: { type: "refs", maxItems: 20 } },
    required: ["date"],
  },
  labresult: {
    label: "Lab result", dept: "health", sensitive: "medical",
    fields: {
      date: { ...D, required: true }, test: t(160, { required: true }), panel: t(120),
      value: t(60, { required: true }), unit: t(30), range: t(80), // exactly as printed: "4.0–5.6", "<200", "negative"
      flag: t(20), // only what the lab printed (H, L, "abnormal"…): Ash never decides
      providerId: REF, docId: REF, notes: ta(2000),
    },
    required: ["date", "test", "value"],
  },
  medication: {
    label: "Medication or supplement", dept: "health", sensitive: "medical",
    fields: { name: t(160, { required: true }), kind: ch(["medication", "supplement"]), dose: t(80), form: t(40), schedule: t(200), times: { type: "strings", max: 5, maxItems: 8 }, start: D, end: D, prescriberId: REF, purpose: t(200), status: ch(["active", "paused", "stopped"]), refillOn: D, notes: ta(2000) },
  },
  vaccination: {
    label: "Vaccination", dept: "health", sensitive: "medical",
    fields: { name: t(160, { required: true }), date: { ...D, required: true }, dose: t(40), providerId: REF, lot: t(40), nextDue: D, docId: REF, notes: t(1000) },
    required: ["name", "date"],
  },
  medhistory: {
    label: "Health history entry", dept: "health", sensitive: "medical",
    fields: { kind: ch(["condition", "allergy", "surgery", "injury", "symptom", "family", "milestone", "other"]), title: t(200, { required: true }), date: D, end: D, status: ch(["ongoing", "resolved", "monitoring", "historical"]), bodyPart: t(80), severity: t(40), notes: ta(4000), providerId: REF, docIds: { type: "refs", maxItems: 20 } },
  },
  screening: {
    label: "Preventive reminder", dept: "health", sensitive: "medical",
    fields: { title: t(160, { required: true }), everyMonths: { type: "int", min: 1, max: 240 }, last: D, providerType: t(60), notes: t(1000), paused: B },
  },
  decision: {
    label: "Decision", dept: "mind", sensitive: "private",
    fields: {
      title: t(300, { required: true }), date: D, context: ta(8000),
      options: { type: "strings", max: 300, maxItems: 12 }, chosen: t(300), reasoning: ta(8000), assumptions: ta(4000),
      expected: ta(4000), risks: ta(4000), confidence: { type: "int", min: 0, max: 100 },
      reviewOn: D, outcome: ta(8000), lessons: ta(8000), status: ch(["open", "reviewed"]),
      area: ch(["personal", "professional", "financial", "health", "other"], "personal"), tags: { type: "tags" },
      /* Sprint 10: the decision matrix. Criteria with a weight (1–5) and whether they're a measure or a feeling; your own
         1–5 score for each option on each; notes per option; a deadline; sources; what's uncertain. Ash sums, never decides. */
      deadline: D, uncertainty: ta(4000),
      criteria: { type: "list", maxItems: 20, of: { name: t(120, { required: true }), weight: { type: "int", min: 1, max: 5 }, kind: ch(["subjective", "objective"]) } },
      scores: { type: "list", maxItems: 240, of: { option: t(300, { required: true }), criterion: t(120, { required: true }), score: { type: "int", min: 1, max: 5 } } },
      optionNotes: { type: "list", maxItems: 12, of: { option: t(300, { required: true }), pros: t(1000), cons: t(1000), cost: t(120) } },
      sources: { type: "strings", max: 500, maxItems: 20 },
    },
  },

  /* ── Lifestyle ── */
  chore: {
    label: "Home task", dept: "lifestyle",
    fields: {
      title: t(200, { required: true }), area: t(40), notes: ta(2000),
      recur: { type: "recur" }, due: D, // one-time tasks use `due`; recurring ones `recur`
      optional: B, paused: B, minutes: { type: "int", min: 1, max: 1440 },
      done: { type: "dates", maxItems: 2000 }, skipped: { type: "dates", maxItems: 500 },
      startOn: D, who: t(40), // optional: whose turn or who usually does it ("Shared", a name)
    },
  },
  asset: {
    label: "Appliance or item", dept: "lifestyle",
    fields: {
      name: t(200, { required: true }), category: ch(["appliance", "electronics", "furniture", "equipment", "vehicle", "system", "other"]),
      area: t(40), brand: t(80), model: t(80), purchased: D, price: pos(1e8), warrantyUntil: D, notes: ta(4000),
      tasks: { type: "list", maxItems: 30, of: { title: t(200, { required: true }), everyDays: { type: "int", min: 1, max: 3650 }, last: D, notes: t(300), everyDist: { type: "int", min: 1, max: 1000000 }, lastOdo: pos(1e7) } },
      service: { type: "list", maxItems: 200, of: { date: { ...D, required: true }, what: t(300, { required: true }), cost: pos(1e7), by: t(100), odometer: pos(1e7) } },
      /* Sprint 10: vehicles (category "vehicle") and links. Readings and fill-ups are facts with dates; distance-based
         maintenance ("every 5,000") uses `everyDist` + `lastOdo`; registration and insurance are dates you entered. */
      odometer: { type: "list", maxItems: 1000, of: { date: { ...D, required: true }, reading: pos(1e7, { required: true }) } },
      fuel: { type: "list", maxItems: 1000, of: { date: { ...D, required: true }, cost: pos(1e6), volume: pos(1e4, { dp: 2 }), odometer: pos(1e7) } },
      distUnit: ch(["mi", "km"]), volUnit: ch(["gal", "l"]), plate: t(20), regDue: D, insDue: D, insurer: t(120),
      docIds: { type: "refs", maxItems: 30 }, // manuals, receipts, warranties, insurance: linked, not copied
    },
  },
  supply: {
    label: "Household supply", dept: "lifestyle",
    fields: {
      name: t(120, { required: true }), category: t(40), qty: pos(100000, { dp: 2 }), unit: t(20),
      purchased: D, everyDays: { type: "int", min: 1, max: 3650 }, preferred: t(200),
      status: ch(["ok", "low", "out"]), onList: B, note: t(300), who: t(40), area: t(40), // Sprint 10: where it's kept (a room)
    },
  },
  renewal: {
    label: "Renewal or obligation", dept: "lifestyle",
    fields: {
      title: t(200, { required: true }), type: ch(["document", "membership", "subscription", "insurance", "warranty", "appointment", "registration", "other"]),
      due: D, recur: { type: "recur" }, remindDays: { type: "int", min: 0, max: 365 },
      reference: t(120), provider: t(120), cost: pos(1e8), notes: ta(4000), status: ch(["active", "done", "cancelled"]),
    },
  },
  /* Sprint 11: an Ask Ash conversation you chose to keep (only when you press Save). Answers can mention money,
     trips or people, so it stays with private items: off the off-site copy unless you allow it. */
  askchat: {
    label: "Saved conversation", dept: "mind", sensitive: "private",
    fields: {
      title: t(200, { required: true }),
      turns: { type: "list", maxItems: 40, of: { role: ch(["user", "assistant"]), text: { type: "textarea", max: 8000, required: true }, tools: { type: "strings", max: 40, maxItems: 20 } } },
      model: t(60), from: t(20), tags: { type: "tags" },
    },
  },
  checklist: {
    label: "Checklist", dept: "lifestyle",
    fields: { title: t(200, { required: true }), items: { type: "list", maxItems: 200, of: { text: t(300, { required: true }), done: B } }, template: B },
  },
  trip: {
    label: "Trip", dept: "travel", sensitive: "travel",
    fields: {
      name: t(200, { required: true }), destination: t(200), start: D, end: D,
      // done = completed; active = in progress (set by you, or shown as in progress while the dates are on)
      status: ch(["idea", "planned", "booked", "active", "done", "cancelled"], "planned"), notes: ta(20000), memories: ta(40000),
      destinations: { type: "list", maxItems: 30, of: { name: t(120, { required: true }), city: t(120), region: t(120), country: t(80), tz: t(60), placeId: REF, from: D, to: D } },
      purpose: ch(["", "leisure", "family", "business", "event", "romantic", "adventure", "other"], ""),
      cover: { type: "url" }, homeTz: t(60), destTz: t(60), tags: { type: "tags" },
      itinerary: { type: "list", maxItems: 400, of: {
        date: D, time: T, end: T, title: t(300, { required: true }), notes: t(1000),
        kind: ch(["activity", "meal", "transport", "rest", "free", "idea", "other"]), status: ch(["planned", "tentative", "confirmed", "done", "skipped"]),
        priority: ch(["normal", "high", "low"]), location: t(200), placeId: REF, cost: pos(1e8), currency: t(3), tz: t(60),
        dur: { type: "int", min: 5, max: 1440 }, alt: B, reservationId: REF,
      } },
      reservations: { type: "list", maxItems: 100, of: { kind: ch(["flight", "lodging", "car", "train", "event", "dining", "other"]), title: t(300, { required: true }), when: t(40), ref: t(120), notes: t(1000) } }, // before Sprint 07: kept as it was; moved into reservation records (migratedAt)
      packing: { type: "list", maxItems: 400, of: { text: t(200, { required: true }), done: B, group: t(40), qty: { type: "int", min: 1, max: 999 }, who: t(60), bag: t(40), note: t(200) } },
      prep: { type: "list", maxItems: 200, of: {
        title: t(200, { required: true }), done: B, doneOn: D, due: D, priority: ch(["normal", "high", "low"]), cat: t(40), who: t(60), note: t(300),
        link: t(80), // "reservation:<id>" or "doc:<id>"
        auto: t(40), // a rule that ticks it when a record satisfies it ("book:flight", "pack", "doc:passport")
      } },
      budget: pos(1e9), budgetPersonal: pos(1e9), currency: t(3),
      review: ta(8000), // after the trip: how it went, what to remember next time
      with: { type: "refs", maxItems: 30 }, // who's coming: people from your People list (their ids)
      highlights: { type: "list", maxItems: 100, of: { title: t(200, { required: true }), kind: ch(["moment", "food", "place", "stay", "transport", "lesson", "tip"]), rating: { type: "int", min: 0, max: 5 }, note: t(1000), placeId: REF, reservationId: REF } },
      wouldReturn: ch(["", "yes", "maybe", "no"], ""), lessons: ta(4000), selfTips: ta(4000),
      goalId: REF, migratedAt: { type: "instant" },
      /* Sprint 10: options you're weighing before booking (compared side by side; nothing is booked), and who to call */
      options: { type: "list", maxItems: 60, of: { kind: ch(["stay", "flight", "train", "car", "activity", "other"]), name: t(200, { required: true }), price: pos(1e9), currency: t(3), nights: { type: "int", min: 0, max: 365 }, url: { type: "url" }, pros: t(500), cons: t(500), note: t(500), picked: B } },
      emergency: { type: "list", maxItems: 20, of: { name: t(120, { required: true }), phone: t(40), role: t(80), note: t(300) } },
    },
  },
  // one booking: a flight (with its segments), a stay, a car, a train, a table, a ticket. The itinerary, the trip's
  // money, the preparation list and the calendar all read this one record.
  reservation: {
    label: "Reservation", dept: "travel", sensitive: "travel",
    fields: {
      tripId: REF, type: ch(["flight", "lodging", "train", "bus", "ferry", "cruise", "car", "transfer", "activity", "attraction", "dining", "concert", "event", "other"]),
      name: t(200, { required: true }), provider: t(120),
      status: ch(["confirmed", "tentative", "waitlist", "changed", "cancelled"]), payment: ch(["unpaid", "deposit", "partial", "paid", "refunded", "free"]),
      travelers: { type: "refs", maxItems: 30 }, // "me" and people ids
      confirmation: t(60), url: { type: "url" }, bookedOn: D,
      start: DT, startTz: t(60), end: DT, endTz: t(60), // local times at each end, with their zones
      location: t(300), placeId: REF, phone: t(40),
      estimate: money(), actual: money(), currency: t(3), actualBase: money(), // actualBase: what the card was charged in your currency
      paidBy: t(60), split: { type: "obj", of: { mode: ch(["payer", "equal", "percent", "fixed"]), among: { type: "refs", maxItems: 30 }, percents: { type: "map", value: { min: 0, max: 100, dp: 4 } }, amounts: { type: "map", value: { min: -1e12, max: 1e12, dp: 3 } } } },
      payments: { type: "list", maxItems: 50, of: { date: { ...D, required: true }, amount: money({ required: true }), kind: ch(["payment", "deposit", "refund"]), due: D, txnId: REF, note: t(200) } },
      txnIds: { type: "refs", maxItems: 20 }, docIds: { type: "refs", maxItems: 20 },
      cancelPolicy: t(1000), cancelBy: D, changePolicy: t(600), insurance: t(300), notes: ta(4000), remind: ch(["", "1", "3", "7", "14"], ""),
      segments: { type: "list", maxItems: 12, of: {
        carrier: t(80), number: t(20), from: t(8), fromName: t(120), to: t(8), toName: t(120),
        dep: DT, depTz: t(60), arr: DT, arrTz: t(60), depTerm: t(20), arrTerm: t(20), gate: t(20),
        cabin: t(40), seat: t(60), coach: t(40), travelers: { type: "refs", maxItems: 30 }, dir: ch(["out", "return", "connect", "leg"]),
      } },
      // flights
      fareClass: t(40), carryOn: t(80), personalItem: t(80), checked: t(80), checkinOpens: DT, loyalty: t(80),
      // stays
      subtype: t(40), checkIn: T, checkOut: T, guests: { type: "int", min: 1, max: 50 }, rooms: t(120), beds: t(120),
      amenities: { type: "strings", max: 40, maxItems: 30 }, rating: { type: "num", min: 0, max: 10, dp: 1 }, reviews: { type: "int", min: 0, max: 1e7 },
      deposit: money(), instructions: ta(4000), image: { type: "url" },
      // cars
      vehicleClass: t(60), vehicle: t(80), drivers: { type: "refs", maxItems: 10 }, driverFee: money(), mileage: t(80), fuel: t(80), fees: money(),
      // tables, tickets, events
      category: t(60), venue: t(200), tickets: t(200), admission: t(1000),
    },
  },
  // a saved place: somewhere you're staying, eating, seeing or want to go. Coordinates only when you or a record gave them.
  place: {
    label: "Place", dept: "travel", sensitive: "travel",
    fields: {
      name: t(160, { required: true }), category: ch(["sight", "food", "stay", "airport", "station", "car", "activity", "shopping", "city", "country", "other", "restaurant", "cafe", "bar", "gym", "park", "museum", "venue", "work", "study", "social"]), // Sprint 11: everyday categories added; the first eleven keep their meaning
      address: t(300), city: t(120), region: t(120), country: t(80), code: t(8),
      lat: { type: "num", min: -90, max: 90, dp: 6 }, lng: { type: "num", min: -180, max: 180, dp: 6 }, tz: t(60),
      status: ch(["saved", "wishlist", "visited", "favorite"]), visited: { type: "dates", maxItems: 200 }, verified: B, // verified: a trip or booking shows you went
      tripIds: { type: "refs", maxItems: 50 }, url: { type: "url" }, rating: { type: "int", min: 0, max: 5 }, notes: ta(2000),
      /* Sprint 11 §9, the places library: price level, what you'd order or do again, occasions you tag it for, people it's
         linked to, and visits with who came. `visited` stays the list of dates Travel reads; `visits` holds the detail. */
      price: { type: "int", min: 1, max: 4 }, favItems: { type: "strings", max: 100, maxItems: 20 }, occasions: { type: "strings", max: 40, maxItems: 12 }, tags: { type: "tags" },
      personIds: { type: "refs", maxItems: 30 }, review: ta(4000), cover: { type: "url" },
      visits: { type: "list", maxItems: 300, of: { date: { ...D, required: true }, people: { type: "refs", maxItems: 20 }, note: t(300), cost: pos(1e6), currency: t(3), rating: { type: "int", min: 0, max: 5 } } },
    },
  },
  // a reusable packing or preparation list
  travelkit: {
    label: "Travel template", dept: "travel", sensitive: "travel", // packing lists can name personal items (medication and the like)
    fields: {
      name: t(120, { required: true }), type: ch(["packing", "prep"]),
      tripType: ch(["any", "international", "domestic", "road", "weekend", "business", "beach", "cold"]),
      items: { type: "list", maxItems: 300, of: { text: t(200, { required: true }), group: t(40), qty: { type: "int", min: 1, max: 999 }, priority: ch(["normal", "high", "low"]), before: { type: "int", min: 0, max: 365 }, auto: t(40), perDay: B } },
    },
  },
  // a document you keep (insurance, warranty, ID…): its details here; the file itself is encrypted on the server
  doc: {
    label: "Document", dept: "lifestyle", sensitive: "documents",
    fields: {
      title: t(200, { required: true }), category: ch(["insurance", "home", "vehicle", "medical", "tax", "warranty", "receipt", "travel", "legal", "identity", "other", "statement", "income", "agreement", "ticket", "booking", "contract", "certificate", "correspondence", "education", "loan"], "other"),
      identity: B, // a passport, licence or ID card: kept to the strictest handling (see server/docs.mjs)
      expires: D, remindDays: { type: "int", min: 0, max: 365 }, issuer: t(120), number4: t(4), notes: ta(4000),
      file: t(60), fileName: t(200), mime: t(60), size: { type: "int", min: 0, max: 50e6 }, sha: t(80),
      purchaseId: REF, tripId: REF, loanId: REF, reservationId: REF,
      taxYear: { type: "int", min: 1990, max: 2100 }, tags: { type: "tags" }, scope: ch(["personal", "business"]),
      /* Sprint 10: a folder of your own, whose document it is, when it was issued, the one it renewed (history), related ones */
      collection: t(80), holder: t(80), issued: D, renewedFrom: REF, related: { type: "refs", maxItems: 20 },
    },
  },
  // something you bought: status only ever from an email or from you, with the evidence kept
  purchase: {
    label: "Purchase", dept: "lifestyle", sensitive: "finance",
    fields: {
      item: t(300, { required: true }), merchant: t(200), date: D, amount: money(), currency: t(3), orderId: t(80),
      status: ch(["ordered", "shipped", "delivered", "returned", "cancelled", "unknown", "wishlist"], "ordered"), evidence: t(300), statusAt: D,
      carrier: t(40), tracking: t(40), returnBy: D, warrantyUntil: D, docId: REF, fromMail: t(120), notes: ta(2000),
      refund: ch(["", "pending", "completed", "denied"], ""), refundAmount: pos(1e9), refundOn: D, disputed: B, txnId: REF, priority: ch(["", "low", "medium", "high"], ""),
    },
  },
  /* ── Sprint 11 §12: purchase research (research.js). Prices are what you saw and entered; nothing is looked up or bought. ── */
  research: {
    label: "Purchase research", dept: "lifestyle", sensitive: "finance",
    fields: {
      title: t(200, { required: true }), category: ch(["", "appliance", "electronics", "furniture", "equipment", "vehicle", "clothing", "collectible", "digital", "home", "travel", "other"], ""),
      status: ch(["researching", "shortlisted", "decided", "bought", "dropped"], "researching"), need: ta(2000), budget: pos(1e9), currency: t(3), decideBy: D,
      criteria: { type: "strings", max: 120, maxItems: 20 },
      options: { type: "list", maxItems: 12, of: {
        name: t(200, { required: true }), brand: t(80), store: t(160), url: { type: "url" }, price: pos(1e9), currency: t(3), rating: { type: "int", min: 0, max: 5 },
        warrantyMonths: { type: "int", min: 0, max: 600 }, lifespanYears: { type: "int", min: 1, max: 100 }, subMonthly: pos(1e6), resale: pos(1e9), financing: t(300),
        features: { type: "strings", max: 200, maxItems: 40 }, pros: { type: "strings", max: 200, maxItems: 20 }, cons: { type: "strings", max: 200, maxItems: 20 }, reviews: t(1000), notes: t(1000), chosen: B,
      } },
      prices: { type: "list", maxItems: 300, of: { date: { ...D, required: true }, option: t(200), price: pos(1e9), store: t(160), url: { type: "url" }, note: t(200) } },
      rationale: ta(4000), purchaseId: REF, assetId: REF,
    },
  },
  person: {
    label: "Person", dept: "lifestyle", sensitive: "relationships", // data stays with Lifestyle (exports, privacy); the People department is its home in the navigation
    fields: {
      name: t(120, { required: true }), relation: t(60), birthday: t(10), anniversary: t(10), // "MM-DD" or "YYYY-MM-DD"
      notes: ta(8000), gifts: { type: "strings", max: 200, maxItems: 50 },
      email: t(200), phone: t(40), // the Inbox treats an address you've saved here as someone you know
      /* Sprint 10, People 3.0 (all optional; a profile grows as you learn things) */
      preferred: t(80), pronunciation: t(120), pronouns: t(40), photo: t(40000, { pattern: /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/ }), location: t(120), tz: t(60), // photo: a small picture you chose (about 10 KB), kept in the record
      languages: { type: "strings", max: 60, maxItems: 20 }, handles: { type: "strings", max: 120, maxItems: 20 }, address: t(300),
      howMet: ta(2000), metOn: D,
      // several classifications at once, each with its own time span: "best friend" and "ex" can both be true now
      relations: { type: "list", maxItems: 20, of: { type: ch(["friend", "best friend", "family", "partner", "ex", "colleague", "client", "mentor", "mentee", "neighbour", "acquaintance", "other"]), since: D, until: D, note: t(200) } },
      circles: { type: "tags" }, // social circles and groups ("College", "Climbing", "Work")
      ties: { type: "list", maxItems: 60, of: { person: REF, rel: t(40) } }, // how they're connected to others you know
      dates: { type: "list", maxItems: 20, of: { label: t(60, { required: true }), date: t(10, { required: true }) } },
      education: ta(2000), work: t(200), career: ta(2000), achievements: ta(4000), goals: ta(2000), circumstances: ta(4000),
      milestones: { type: "list", maxItems: 60, of: { date: D, title: t(200, { required: true }) } },
      movies: { type: "strings", max: 120, maxItems: 50 }, shows: { type: "strings", max: 120, maxItems: 50 }, games: { type: "strings", max: 120, maxItems: 50 },
      books: { type: "strings", max: 120, maxItems: 50 }, music: { type: "strings", max: 120, maxItems: 50 }, hobbies: { type: "strings", max: 120, maxItems: 50 },
      restaurants: { type: "strings", max: 120, maxItems: 50 }, foods: { type: "strings", max: 120, maxItems: 50 }, drinks: { type: "strings", max: 120, maxItems: 50 },
      colors: { type: "strings", max: 40, maxItems: 20 }, activities: { type: "strings", max: 120, maxItems: 50 }, sports: { type: "strings", max: 120, maxItems: 50 },
      travel: { type: "strings", max: 120, maxItems: 50 }, diet: t(300),
      prefMethod: ch(["", "text", "call", "video", "email", "in person", "social"], ""), prefTimes: t(120),
      topics: { type: "strings", max: 120, maxItems: 50 },
      questions: { type: "list", maxItems: 100, of: { text: t(300, { required: true }), done: B, on: D } }, // things to ask them
      remember: { type: "list", maxItems: 100, of: { text: t(300, { required: true }), on: D } }, // things to remember
      updates: { type: "list", maxItems: 100, of: { text: t(300, { required: true }), on: D } }, // news they shared
      promises: { type: "list", maxItems: 60, of: { text: t(300, { required: true }), due: D, done: B } }, // things you said you'd do
      plans: { type: "list", maxItems: 60, of: { text: t(300, { required: true }), date: D, done: B } }, // plans you talked about
      followUp: D, contactEvery: { type: "int", min: 3, max: 730 }, // your own catch-up rhythm, in days (optional; never a score)
      boundaries: ta(4000), // what they've told you matters to them; private: never searched, shared or sent to AI
      private: B, favorite: B,
    },
  },
  /* ── Sprint 11 §13.2: gifts you give and receive (gifts.js). Private by default, like everything about people. ── */
  gift: {
    label: "Gift", dept: "lifestyle", sensitive: "relationships",
    fields: {
      title: t(200, { required: true }), dir: ch(["give", "received"], "give"), people: { type: "refs", maxItems: 10 },
      occasion: ch(["", "birthday", "anniversary", "holiday", "wedding", "graduation", "baby", "thank-you", "housewarming", "just because", "other"], ""), occasionDate: D,
      category: t(60), status: ch(["idea", "planned", "bought", "wrapped", "given", "received", "dropped"], "idea"),
      budget: pos(1e7), cost: pos(1e7), currency: t(3), store: t(160), url: { type: "url" },
      purchaseId: REF, txnId: REF, delivery: ch(["", "ordered", "shipped", "delivered"], ""), givenOn: D, notes: ta(2000),
      fromPref: t(60), // the interest on their record it came from, when it was a suggestion you kept
    },
  },
  interaction: {
    // one moment with people you know: a call, a meal, a trip, a gift… the People timeline is made of these
    label: "Interaction", dept: "lifestyle", sensitive: "relationships",
    fields: {
      date: { ...D, required: true }, time: T,
      type: ch(["meeting", "call", "message", "outing", "meal", "trip", "conversation", "gift", "celebration", "project", "event", "other"]),
      people: { type: "refs", maxItems: 30 }, title: t(200), place: t(200), notes: ta(8000),
      eventId: REF, tripId: REF, txnId: REF, // the calendar event, trip or spending it was part of (links, not copies)
      gift: { type: "obj", of: { dir: ch(["given", "received"]), item: t(200), cost: pos(1e7) } },
      highlight: B, private: B,
    },
    required: ["date"],
  },
  experience: {
    label: "Experience", dept: "lifestyle", sensitive: "relationships",
    fields: {
      title: t(300, { required: true }), kind: ch(["idea", "date", "place", "activity", "bucket", "memory"]),
      status: ch(["someday", "planned", "done"]), date: D, with: t(200), place: t(200), cost: pos(1e8), notes: ta(8000),
      /* Sprint 10: the life archive. People from your list, the trip it was part of, a theme, tags, and whether it's a
         favourite or one of the year's highlights. A place is only ever what you type: nothing is tracked. */
      category: ch(["", "adventure", "restaurant", "concert", "event", "celebration", "achievement", "friendship", "travel", "milestone", "first", "other"], ""),
      people: { type: "refs", maxItems: 30 }, tripId: REF, tags: { type: "tags" }, favorite: B, highlight: B, endDate: D,
    },
  },

  /* ── Wealth ── */
  account: {
    label: "Account", dept: "wealth", sensitive: "finance",
    fields: {
      name: t(120, { required: true }), type: ch(["checking", "savings", "cash", "investment", "retirement", "credit", "loan", "asset", "liability"]),
      institution: t(120), currency: t(3), liquid: B, exclude: B, // exclude = left out of net worth
      scope: ch(["personal", "business"]), // business accounts stay apart unless Settings says to include them
      balances: { type: "list", maxItems: 2000, of: { date: { ...D, required: true }, amount: money({ required: true }), source: ch(["manual", "import", "connected", "calculated"]) } },
      notes: ta(4000), last4: t(4),
      extId: t(160), // a connected account (SimpleFIN): "sf:<connection>|<account>"; its balances arrive on their own
      // credit cards (never the card number, security code or a password: only what's on a statement)
      limit: pos(1e10), apr: { type: "num", min: 0, max: 100, dp: 3 }, annualFee: pos(1e6), feeMonth: { type: "int", min: 1, max: 12 },
      closingDay: { type: "int", min: 1, max: 31 }, dueDay: { type: "int", min: 1, max: 31 }, minPay: pos(1e9), autopay: ch(["", "full", "statement", "minimum", "fixed"], ""), rewardsProgram: t(120),
      statements: { type: "list", maxItems: 240, of: { close: { ...D, required: true }, balance: money({ required: true }), min: pos(1e9), due: D, paid: money(), interest: money(), fees: money() } },
      /* Sprint 11 §11: card benefits and credits (a travel credit, a streaming credit, lounge visits…) and what you used */
      benefits: { type: "list", maxItems: 30, of: { name: t(120, { required: true }), value: pos(1e7), period: ch(["once", "monthly", "quarterly", "semiannual", "annual"], "annual"), resetMonth: { type: "int", min: 1, max: 12 }, expires: D, note: t(300),
        uses: { type: "list", maxItems: 200, of: { date: { ...D, required: true }, amount: pos(1e7), note: t(200) } } } },
      // other assets and liabilities
      acquired: D, cost: pos(1e12), valueSource: t(200), ownership: { type: "num", min: 0, max: 100, dp: 2 }, financingId: REF, docIds: { type: "refs", maxItems: 20 },
      subtype: t(40), // brokerage, ira, 401k, crypto, property, vehicle…
    },
  },
  // what you hold in an investment account, as of the date of the file (or connection) it came from
  holding: {
    label: "Holding", dept: "wealth", sensitive: "finance",
    fields: {
      accountId: { ...REF, required: true }, symbol: t(24, { required: true }), name: t(200),
      qty: { type: "num", min: -1e12, max: 1e12, dp: 8 }, price: { type: "num", min: 0, max: 1e12, dp: 8 }, value: money({ required: true }), // units of crypto need the decimals
      cost: { type: "num", min: -1e12, max: 1e12 }, // total cost basis, when the file gives it (unknown otherwise, never zero)
      assetClass: ch(["stock", "fund", "bond", "cash", "crypto", "other"]),
      asOf: { ...D, required: true }, source: ch(["import", "connected", "manual"]), importId: t(60),
    },
  },
  // one line of investment activity: a buy, sale, dividend, interest, fee or transfer (a fact; gains are calculated)
  trade: {
    label: "Investment activity", dept: "wealth", sensitive: "finance",
    fields: {
      date: { ...D, required: true }, accountId: REF,
      action: ch(["buy", "sell", "dividend", "interest", "reinvest", "fee", "deposit", "withdrawal", "transfer_in", "transfer_out", "split", "convert", "sweep", "other"]),
      symbol: t(24), name: t(200), qty: { type: "num", min: -1e12, max: 1e12, dp: 8 }, price: { type: "num", min: 0, max: 1e12, dp: 8 },
      amount: money(), fees: { type: "num", min: 0, max: 1e12 }, text: t(300), note: t(300),
      importId: t(60), hash: t(160),
    },
  },
  txn: {
    label: "Transaction", dept: "wealth", sensitive: "finance",
    fields: {
      date: { ...D, required: true }, amount: money({ required: true }), // positive in, negative out
      kind: ch(["expense", "income", "transfer", "refund", "reimbursement", "payment"]), // transfers and card payments never count as spending; refunds and reimbursements reduce it
      accountId: REF, toAccountId: REF, category: t(60), merchant: t(200), note: t(1000),
      exceptional: B, recurring: B, importId: t(60), hash: t(80),
      catBy: ch(["", "you", "rule", "history", "bank"], ""), // where the category came from: yours is never overwritten
      tripId: REF, // spent on a trip
      pairId: t(60), // the other half of a transfer or card payment
      splits: { type: "list", maxItems: 20, of: { category: t(60, { required: true }), amount: money({ required: true }) } },
      billId: REF, loanId: REF, purchaseId: REF, tags: { type: "tags" }, scope: ch(["", "personal", "business"], ""),
      origAmount: money(), origCurrency: t(3), // what the bank or file said, before any conversion or correction
      dupOf: REF, // you marked it as a copy of another transaction: kept, but not counted twice
    },
  },
  bill: {
    label: "Bill or subscription", dept: "wealth", sensitive: "finance",
    fields: {
      name: t(200, { required: true }), amount: pos(1e9), kind: ch(["bill", "subscription", "debt", "insurance", "other"]),
      recur: { type: "recur" }, due: D, accountId: REF, category: t(60), autopay: B, remindDays: { type: "int", min: 0, max: 60 },
      status: ch(["active", "paused", "cancelled", "trial", "expired"]), notes: t(1000),
      merchantKey: t(80), // confirmed from a detected recurring charge: its transactions are matched by merchant
      currency: t(3), started: D, trialEnds: D, renewsOn: D, terms: t(500), usage: t(1000), cancelUrl: { type: "url" }, cancelHow: t(1000),
      scope: ch(["personal", "business"]), logo: { type: "url" }, cancelledOn: D,
      prices: { type: "list", maxItems: 120, of: { date: { ...D, required: true }, amount: money({ required: true }), note: t(200) } }, // price history: facts, oldest first
      installment: B, // a payment plan, not a subscription: it ends
      /* Sprint 10: the notice the terms ask for before cancelling, who shares it and your share, and alternatives you noted */
      noticeDays: { type: "int", min: 0, max: 365 }, sharedWith: { type: "refs", maxItems: 12 }, sharePct: { type: "num", min: 0, max: 100, dp: 2 }, alternatives: t(1000),
    },
  },
  // something shared: a dinner, a stay, a utility bill — who paid, who it was for and how it splits. Travel and
  // Wealth both read these, and settlements (peer payments) pay them off without changing what they cost.
  expense: {
    label: "Shared expense", dept: "wealth", sensitive: "finance",
    fields: {
      title: t(200, { required: true }), category: t(60), date: D,
      estimate: money(), actual: money(), currency: t(3), actualBase: money(),
      paidBy: t(60), // "me" or a person's id
      paid: ch(["paid", "due", "planned"]),
      split: { type: "obj", of: { mode: ch(["payer", "equal", "percent", "fixed"]), among: { type: "refs", maxItems: 30 }, percents: { type: "map", value: { min: 0, max: 100, dp: 4 } }, amounts: { type: "map", value: { min: -1e12, max: 1e12, dp: 3 } } } },
      tripId: REF, reservationId: REF, activityId: t(60), txnIds: { type: "refs", maxItems: 20 }, docId: REF,
      notes: ta(2000), scope: ch(["personal", "business"]),
    },
  },
  // a payment between you and someone else (Venmo, Zelle, cash…): a reimbursement, your share, a gift, a loan or a repayment
  peer: {
    label: "Peer payment", dept: "wealth", sensitive: "finance",
    fields: {
      date: { ...D, required: true }, person: REF, name: t(120), dir: ch(["received", "sent"]), amount: pos(1e10, { required: true }), currency: t(3),
      platform: ch(["venmo", "zelle", "cashapp", "paypal", "applecash", "bank", "cash", "other"]),
      purpose: ch(["unclassified", "shared", "reimbursement", "purchase", "gift", "loan", "repayment", "interest", "transfer"]),
      status: ch(["completed", "pending", "cancelled", "failed"]), ref: t(80), note: t(500), category: t(60),
      txnId: REF, loanId: REF, tripId: REF, expenseId: REF, docId: REF, importId: t(60), hash: t(80),
    },
  },
  // money lent or borrowed. Payments, fees, rate changes and write-offs are recorded as they happen; balances,
  // interest and payoff dates are worked out from them by the loan's own method (js/hq/money.js).
  loan: {
    label: "Loan", dept: "wealth", sensitive: "finance",
    fields: {
      name: t(160, { required: true }), dir: ch(["lent", "borrowed"]), type: ch(["personal", "informal", "family", "vehicle", "student", "mortgage", "business", "other"]),
      person: REF, counterparty: t(120), start: D, principal: pos(1e12, { required: true }), currency: t(3),
      ratePct: { type: "num", min: 0, max: 100, dp: 4 }, rateType: ch(["none", "fixed", "variable"]),
      method: ch(["zero", "simple-daily", "monthly", "amortizing"]), dayCount: { type: "int", min: 360, max: 365 }, compounding: ch(["none", "monthly", "daily", "annual"]),
      perYear: { type: "int", min: 1, max: 52 }, payment: pos(1e10), n: { type: "int", min: 1, max: 1200 }, firstDue: D, maturity: D, graceDays: { type: "int", min: 0, max: 3650 },
      fees: t(500), status: ch(["active", "paid", "written-off", "restructured", "paused"]), docIds: { type: "refs", maxItems: 20 }, accountId: REF, notes: ta(4000),
      events: { type: "list", maxItems: 2000, of: { date: { ...D, required: true }, type: ch(["payment", "fee", "writeoff", "advance", "correction"]), amount: money({ required: true }), interest: money(), principal: money(), note: t(300), txnId: REF, peerId: REF } },
      rates: { type: "list", maxItems: 100, of: { date: { ...D, required: true }, ratePct: { type: "num", min: 0, max: 100, dp: 4, required: true }, note: t(200) } },
      /* Sprint 10: a fixed premium on top of what was lent (charged once, like interest up front), a custom plan of
         agreed dates and amounts, the late fee the agreement mentions (a note: never charged automatically), the order
         payments pay things off, changes to the terms, the loan this one replaced, and non-cash obligations */
      premium: pos(1e12),
      custom: { type: "list", maxItems: 600, of: { date: { ...D, required: true }, amount: money({ required: true }), note: t(200) } },
      lateFee: pos(1e9), allocation: ch(["standard", "principal-first"]),
      amendments: { type: "list", maxItems: 100, of: { date: { ...D, required: true }, change: t(300, { required: true }), note: t(500) } },
      replaces: REF,
      noncash: { type: "list", maxItems: 50, of: { text: t(300, { required: true }), due: D, done: B } },
    },
  },
  // points, miles and cashback: a balance over time. Worth cash only at a value per point you set, labelled as such.
  loyalty: {
    label: "Rewards balance", dept: "wealth", sensitive: "finance",
    fields: {
      program: t(120, { required: true }), type: ch(["points", "miles", "cashback", "other"]), accountId: REF,
      balances: { type: "list", maxItems: 500, of: { date: { ...D, required: true }, amount: { type: "num", min: -1e12, max: 1e12, dp: 2, required: true } } },
      valuePer: { type: "num", min: 0, max: 1000, dp: 4 }, valueSource: t(200), expires: D, notes: t(1000),
    },
  },
  fgoal: {
    label: "Savings goal", dept: "wealth", sensitive: "finance",
    fields: {
      name: t(200, { required: true }), kind: ch(["savings", "emergency", "purchase", "debt", "milestone", "travel", "investment", "custom"]),
      target: pos(1e12, { required: true }), accountId: REF, deadline: D, monthly: pos(1e9),
      accountIds: { type: "refs", maxItems: 10 }, allocated: pos(1e12), // allocated: how much of the account's balance this goal counts as its own
      priority: ch(["medium", "high", "low"]), goalId: REF, tripId: REF, loanId: REF,
      milestones: { type: "list", maxItems: 20, of: { title: t(120, { required: true }), amount: pos(1e12), done: B } },
      contributions: { type: "list", maxItems: 2000, of: { date: { ...D, required: true }, amount: money({ required: true }), note: t(200) } },
      status: ch(["active", "paused", "done"]), notes: ta(4000),
    },
  },
  // an automation rule (js/hq/rules.js explains them; server/rules.mjs runs them)
  autorule: {
    label: "Rule", dept: "overview",
    fields: {
      name: t(120, { required: true }), on: B, trigger: ch(["mail", "txn", "event", "task", "schedule"]), match: ch(["all", "any"]),
      conds: { type: "list", maxItems: 8, of: { field: t(30, { required: true }), op: t(12, { required: true }), value: t(200) } },
      acts: { type: "list", maxItems: 5, of: { type: t(30, { required: true }), value: t(200), days: { type: "int", min: 0, max: 365 } } },
      // Sprint 11 §22: what to do when the conditions don't hold, review-first, and the schedule of a scheduled rule
      elseActs: { type: "list", maxItems: 5, of: { type: t(30, { required: true }), value: t(200), days: { type: "int", min: 0, max: 365 } } },
      review: B, every: ch(["", "daily", "weekly", "monthly"], ""), day: { type: "int", min: 0, max: 28 },
      external: B, // you allowed this rule to change things in another service (Gmail), where that service's permission allows
      since: { type: "instant" }, // it only sees items that arrive after this (set when you turn it on)
      paused: t(200), template: t(40), notes: t(500),
    },
  },
  bizmetric: {
    label: "Business metric", dept: "wealth", sensitive: "finance",
    // Sprint 12: `from` is where the figure came from (e.g. "Specular HQ monthly report"). It was `source`, which is every
    // record's provenance, so cleanRecord overwrote what you typed with "manual"; legacy text is carried over below.
    fields: { period: { ...D, required: true }, metric: ch(["revenue", "profit", "owner-pay", "hours", "reclaimed", "milestone", "other"]), value: money(), label: t(200), from: t(120), note: t(500) },
    legacy: (raw, out) => { if (out.from === undefined && typeof raw.source === "string" && !PROVENANCE.includes(raw.source)) out.from = raw.source.replace(/\s+/g, " ").trim().slice(0, 120) || undefined; },
  },

  /* ── Goals ── */
  goal: {
    label: "Goal", dept: "goals",
    fields: {
      title: t(300, { required: true }), description: ta(8000), motivation: ta(4000),
      area: ch(GOAL_AREAS.map((a) => a.id), "personal"),
      horizon: ch(["week", "month", "quarter", "year", "multi-year", "open", "5-year", "vision", "lifetime"], "quarter"), // Sprint 10 adds 5-year, vision and lifetime
      parent: REF, // a subgoal of another goal (its id)
      related: { type: "strings", max: 60, maxItems: 12 }, // goals this one connects to on the Life Map (ids), either way
      status: ch(["planned", "active", "paused", "completed", "archived", "abandoned"], "active"), priority: ch(["low", "medium", "high"], "medium"),
      start: D, target: D,
      hoursPerWeek: { type: "num", min: 0, max: 168, dp: 1 }, budget: money(), lessons: ta(8000), // Sprint 10: what it asks of you, and what you learned (kept when abandoned too)
      measure: ch(["milestones", "number", "linked", "done"], "milestones"),
      unit: t(30), startValue: money(), targetValue: money(), link: t(60), // link: a metric another department keeps
      log: { type: "list", maxItems: 2000, of: { date: { ...D, required: true }, value: money(), note: t(500) } },
      milestones: { type: "list", maxItems: 50, of: { title: t(200, { required: true }), due: D, done: B, doneOn: D } },
      revisions: { type: "list", maxItems: 100, of: { date: { ...D, required: true }, note: t(500, { required: true }) } },
      reviewOn: D, notes: ta(8000), completedOn: D, reflection: ta(8000),
      dependsOn: { type: "strings", max: 60, maxItems: 10 }, // other goals this one waits on (their ids)
    },
  },
  /* ── Captures: a line typed without deciding where it goes; filed later (captureview.js) ── */
  capture: {
    label: "Capture", dept: "overview", sensitive: "journal", // could be anything personal: kept out of off-site copies unless allowed
    fields: {
      text: t(2000, { required: true }), status: ch(["inbox", "filed", "dismissed"], "inbox"),
      suggested: ch(["event", "task", "shopping", "note", "idea", "goal", "journal", "trip", "admin"], "note"),
      filedKind: t(20), filedId: t(80), filedAt: D,
    },
  },
  // Sprint 08: what Autopilot changed, with what each field was before, so it can be undone (autopilot.js)
  autolog: {
    label: "Automation history", dept: "overview", sensitive: "finance", // names merchants and categories: kept out of off-site copies unless allowed
    fields: {
      at: { type: "instant", required: true }, det: t(30, { required: true }), title: t(300), auto: B,
      ops: { type: "list", maxItems: 300, of: { kind: t(20, { required: true }), id: t(80, { required: true }), field: t(30, { required: true }), from: t(200), to: t(200), key: t(300), det: t(30) } },
      undoneAt: { type: "instant" },
    },
  },
  /* ── Sprint 10: data received from another app through the Ecosystem Bridge (server/ecosystem.mjs) ── */
  bridged: {
    // a read-only copy of a record that belongs to Specular HQ or Entertainment OS; it changes only at its source
    label: "From another app", dept: "overview",
    fields: {
      app: ch(["specular-hq", "entertainment-os"]), category: t(60, { required: true }), type: t(30), recordId: t(120, { required: true }),
      rev: { type: "int", min: 1, max: 9007199254740991 }, eventId: t(120), at: { type: "instant" },
      deleted: B, payload: { type: "json", max: 4000 },
      hidden: B, note: t(500), // the owner's own marks, kept through updates
      private: B, // money categories are kept off-site like the finance group
    },
  },
  habit: {
    label: "Habit", dept: "goals",
    fields: {
      title: t(200, { required: true }), area: ch(["health", "appearance", "time", "mind", "wealth", "lifestyle", "personal"], "personal"),
      kind: ch(["check", "quantity", "duration"]), target: pos(100000, { dp: 2 }), unit: t(20),
      freq: ch(["daily", "weekdays", "perWeek", "perMonth"]), days: { type: "strings", max: 1, maxItems: 7 }, times: { type: "int", min: 1, max: 31 },
      link: t(40), // reading · workout · grooming · focus · meditation · journal · steps · water · sleep
      optional: B, paused: B, start: D, goalId: REF,
      log: { type: "map", keys: "date", value: { min: 0, max: 100000, dp: 2 } },
      notes: ta(2000),
    },
  },
};

export const KIND_IDS = Object.keys(KINDS);

/** Fields every record can carry. `hist` is written by the server on each save (a page can't forge it). */
const GENERIC = {
  links: { type: "list", maxItems: 60, of: { k: { type: "text", max: 20, required: true }, id: { ...REF, required: true }, rel: t(30) } },
  prov: { type: "obj", of: {
    via: ch(["manual", "import", "connected", "mail", "rule", "template", "external", "calculated", "estimated"], "manual"),
    ref: t(160), label: t(120), batch: t(60), at: { type: "instant" }, conf: { type: "num", min: 0, max: 1, dp: 2 },
  } },
  hist: { type: "list", maxItems: 40, of: { at: { type: "instant", required: true }, by: t(30), f: { type: "strings", max: 40, maxItems: 60 }, note: t(200), was: { type: "json", max: 2000 } } },
};

/** Privacy groups: what stays on the server unless you choose otherwise (Settings → Privacy & data). */
export const SENSITIVE_GROUPS = {
  journal: "Journal entries",
  private: "Decisions & private items",
  finance: "Finances",
  relationships: "People & experiences",
  travel: "Trips, reservations & places",
  calendars: "Events from outside calendars",
  documents: "Documents",
  medical: "Medical records",
};
export const sensitiveKinds = (group) => KIND_IDS.filter((k) => KINDS[k].sensitive === group);
/**
 * The privacy group a record belongs to: its kind's; "private" for a task, event or note marked private;
 * "calendars" for an event that came from outside (a subscription, an .ics file, a connected calendar),
 * which can hold other people's details and so stays out of copies unless you allow it.
 */
export const groupOf = (kind, rec) => KINDS[kind]?.sensitive || (rec?.private === true ? "private" : null)
  || (kind === "event" && (rec?.sub || rec?.extId || rec?.gcal) ? "calendars" : null);

/**
 * A copy of an export (`{ library, hq, … }`) without the privacy groups
 * `allowed` doesn't name. Used for the off-site link, the Google Sheet and
 * this browser's recovery copy. `omitted` lists what was left out so a
 * restore knows not to treat a missing record as deleted.
 */
export function stripPrivate(doc, allowed = {}) {
  if (!doc || typeof doc !== "object") return doc;
  const out = { ...doc, library: { ...(doc.library || {}) } };
  const omitted = new Set();
  for (const k of KIND_IDS) {
    const list = out.library[`${k}s`];
    if (!Array.isArray(list)) continue;
    const kept = list.filter((r) => {
      if (k === "doc" && r?.identity) { omitted.add("documents"); return false; } // identity documents never leave, whatever is allowed
      const g = groupOf(k, r); if (g && !allowed[g]) { omitted.add(g); return false; } return true;
    });
    if (KINDS[k].sensitive && !allowed[KINDS[k].sensitive]) { delete out.library[`${k}s`]; omitted.add(KINDS[k].sensitive); } else out.library[`${k}s`] = kept;
  }
  if (!allowed.finance && out.hq && typeof out.hq === "object") { out.hq = { ...out.hq, wealth: undefined }; omitted.add("finance"); }
  out.omitted = [...omitted].sort();
  return out;
}

let seq = 0;
/** A new id: a prefix, the time and a little randomness ("t_lq3x9k2a7"). */
export function newId(prefix = "r") {
  seq = (seq + 1) % 1296;
  return `${prefix}_${Date.now().toString(36)}${seq.toString(36).padStart(2, "0")}${Math.random().toString(36).slice(2, 5)}`;
}

/**
 * One record of `kind`, checked. Returns null if it can't be kept (missing
 * required fields, unknown kind). Timestamps: createdAt kept if valid,
 * updatedAt set now.
 */
/** Every record's provenance (the shared `source` field). */
export const PROVENANCE = ["manual", "import", "external", "template", "connected"];

export function cleanRecord(kind, raw, now = new Date()) {
  const def = KINDS[kind];
  if (!def || !raw || typeof raw !== "object") return null;
  const out = cleanShape(def.fields, raw);
  if (!out) return null;
  for (const k of def.required || []) if (out[k] === undefined) return null;
  // Sprint 10: a kind that must never hold a password, recovery code or seed phrase refuses the whole record
  if (def.noSecrets && Object.values(out).some((v) => typeof v === "string" && looksSecret(v))) return null;
  out.id = typeof raw.id === "string" && ID_RE.test(raw.id) ? raw.id : newId(kind.slice(0, 2));
  const iso = (v) => (typeof v === "string" && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null);
  out.createdAt = iso(raw.createdAt) || now.toISOString();
  out.updatedAt = now.toISOString();
  if (raw.archived === true) out.archived = true;
  if (typeof def.legacy === "function") def.legacy(raw, out); // a field renamed away from a shared name (Sprint 12)
  out.source = PROVENANCE.includes(raw.source) ? raw.source : "manual";
  // shared by every kind (js/hq/links.js): extra links, where it came from, and its change history
  const links = cleanField(GENERIC.links, raw.links); if (links) out.links = links.map((l) => ({ k: l.k, id: l.id, ...(l.rel ? { rel: l.rel } : {}) }));
  const prov = cleanField(GENERIC.prov, raw.prov); if (prov) out.prov = prov;
  const hist = cleanField(GENERIC.hist, raw.hist); if (hist) out.hist = hist.map(({ id: _row, ...h }) => h);
  // Sprint 11: your own fields (customfields.js), shape-checked here; a kind that refuses secrets refuses them there too
  if (!NO_CUSTOM.includes(kind)) {
    const x = cleanCustom(raw.x);
    if (x && def.noSecrets && Object.values(x).some((v) => typeof v === "string" && looksSecret(v))) return null; // refused whole, like its own fields
    if (x) out.x = x;
  }
  return out;
}

/** CLEAN-map entries for the server's items route (one per kind). */
export const RECORD_CLEAN = Object.fromEntries(KIND_IDS.map((k) => [k, (raw) => cleanRecord(k, raw)]));

/** What a department export can hold. Health's covers its daily log, which also carries grooming and reading. */
export const EXPORT_DEPTS = ["health", "time", "mind", "wealth", "travel", "lifestyle", "goals"];
const HEALTH_LISTS = ["foods", "meals", "rewards", "recipes", "combos", "products", "books"];

/**
 * Part of an export (`doc`): only the departments named. Marked `partial`, so
 * importing it adds and updates without clearing anything it doesn't carry.
 * Settings aren't included (Export everything has them).
 */
export function departmentExport(doc, depts, { leavePrivate = false } = {}) {
  const want = new Set((depts || []).filter((d) => EXPORT_DEPTS.includes(d)));
  const out = { partial: true, departments: [...want], days: want.has("health") ? doc?.days || {} : {}, library: {}, exportedAt: doc?.exportedAt, format: doc?.format };
  if (want.has("health")) {
    Object.assign(out, { goals: doc?.goals, plan: doc?.plan ?? null, grooming: doc?.grooming ?? null });
    for (const k of HEALTH_LISTS) if (Array.isArray(doc?.library?.[k])) out.library[k] = doc.library[k];
  }
  for (const k of KIND_IDS) if (want.has(KINDS[k].dept) && Array.isArray(doc?.library?.[`${k}s`])) out.library[`${k}s`] = doc.library[`${k}s`];
  return leavePrivate ? stripPrivate(out, {}) : out;
}

/* ── HQ settings (meta "hq") ───────────────────────────────────────────── */

export const DEPT_IDS = ["overview", "health", "appearance", "time", "mind", "people", "wealth", "travel", "lifestyle", "goals"];
/** How a category's hours are classed for leverage (Time → Leverage). Optional, yours to change. */
export const TIME_CLASSES = { strategic: "Strategic", creative: "Creative", operations: "Routine operations", admin: "Admin", meetings: "Meetings", delegatable: "Could be delegated", automatable: "Could be automated", personal: "Personal" };
export const DEFAULT_TIME_CATEGORIES = [
  { id: "strategic", name: "Strategic work", group: "work", cls: "strategic" }, { id: "operational", name: "Operational work", group: "work", cls: "operations" },
  { id: "meetings", name: "Meetings", group: "work", cls: "meetings" }, { id: "admin", name: "Admin", group: "work", cls: "admin" },
  { id: "learning", name: "Learning", group: "growth" }, { id: "exercise", name: "Exercise", group: "health" },
  { id: "personal", cls: "personal", name: "Personal", group: "personal" }, { id: "relationships", cls: "personal", name: "Relationships", group: "personal" },
  { id: "household", cls: "personal", name: "Household", group: "personal" }, { id: "travel", cls: "personal", name: "Travel", group: "personal" },
  { id: "entertainment", cls: "personal", name: "Entertainment", group: "personal" }, { id: "rest", cls: "personal", name: "Rest", group: "personal" },
];
export const DEFAULT_PROMPTS = {
  morning: ["What matters most today?", "What would make today a good day?"],
  evening: ["What went well?", "What caused unnecessary stress?", "What did I learn?", "What could I improve tomorrow?", "What am I grateful for?"],
};
export const DEFAULT_AREAS = ["Kitchen", "Bathroom", "Bedroom", "Living room", "Office", "Laundry", "Floors", "Storage", "General"];
export const DEFAULT_SPEND_CATEGORIES = ["Housing", "Utilities", "Groceries", "Dining", "Transport", "Health", "Personal care", "Shopping", "Subscriptions", "Entertainment", "Travel", "Gifts", "Education", "Insurance", "Fees", "Other"];
export const DEFAULT_INCOME_CATEGORIES = ["Salary", "Owner pay", "Business income", "Interest", "Refunds", "Gifts", "Other income"];
export const OVERVIEW_WIDGETS = ["briefing", "quick", "departments", "agenda", "attention", "priorities", "progress", "accomplished"];
/**
 * The command center's widgets (js/hq/widgets.js draws them). A layout is an ordered list of
 * { id, w } — w is the width in quarters of the grid (1–4) — kept separately for a desktop and a
 * phone, so each can be arranged for its screen. Missing = the recommended layout.
 */
export const CC_WIDGETS = ["brief", "capture", "agenda", "priorities", "attention", "hydration", "steps", "sleep", "nutrition", "training", "habits", "goals", "focus",
  "spending", "bills", "inbox", "insights", "travel", "reflection", "business", "lifemap", "departments", "accomplished", "progress", "quick",
  // Sprint 12: widgets later sprints registered (R.widgets) were offered in the Overview's tray but dropped from the saved layout
  "subscriptions", "networth", "loans", "owed", "moneyalerts", "timeline", "projects", "weather"];
function cleanLayout(v) {
  if (!Array.isArray(v)) return null;
  const seen = new Set();
  const out = [];
  for (const x of v.slice(0, 40)) {
    const id = typeof x === "string" ? x : x?.id;
    if (!CC_WIDGETS.includes(id) || seen.has(id)) continue;
    seen.add(id);
    const w = Math.round(Number(x?.w));
    out.push({ id, w: w >= 1 && w <= 4 ? w : 1 });
  }
  return out;
}

export const DEFAULT_HQ = {
  profile: { name: "" },
  departments: Object.fromEntries(DEPT_IDS.map((d) => [d, true])),
  overview: { order: OVERVIEW_WIDGETS, hidden: [], layouts: { desktop: null, mobile: null }, command: { today: true, needs: true, week: true }, arrange: "depts", quick: null },
  time: {
    categories: DEFAULT_TIME_CATEGORIES,
    workDays: [1, 2, 3, 4, 5], workStart: "09:00", workEnd: "17:30",
    blocks: [], // time-block template: [{ days, start, end, label, kind }]
    focusGoalMin: 0, hourValue: 0, goalHours: 0, // Sprint 10: hours a week you have for goals (0 = not set)
  },
  mind: { prompts: DEFAULT_PROMPTS, promptsOn: true, meditationGoalMin: 0, templates: [], reminder: { journal: "", meditate: "" } },
  lifestyle: { areas: DEFAULT_AREAS },
  travel: { mode: null },
  wealth: { currency: "USD", spend: DEFAULT_SPEND_CATEGORIES, income: DEFAULT_INCOME_CATEGORIES, budgets: [], fx: {}, rules: [], mappings: {}, imports: [], dismissed: {}, includeBusiness: false, scenarios: null, largeAt: 500 },
  calendar: { show: { tasks: true, chores: false, renewals: true, bills: true, trips: true, reservations: true, money: true, birthdays: true, milestones: true, health: true, blocks: true, linked: true }, from: 0, to: 24, workweek: false, view: { desktop: "week", phone: "agenda" }, density: "cozy", colorBy: "category", allDayMax: 3, scope: "all", shade: true },
  // how times read across Ash HQ: "12" (2:30 PM) or "24" (14:30)
  display: { clock: "12" },
  privacy: { offsite: {}, local: {}, browserCopy: true, searchSensitive: true, discreet: true },
  briefing: { depts: {}, evening: 16, morningAt: "07:30", eveningAt: "19:00", weeklyDay: 0, weeklyAt: "17:00", deliver: { morning: false, evening: false, weekly: false }, detail: "short" }, // evening: the hour the page turns into the evening review; the rest: delivery (Sprint 11, off until chosen)
  // Life Map: areas you've hidden; year plans: { "2027": { theme, words, focus: [area ids], objectives: { area: text }, why, review } }
  lifemap: { hidden: [] },
  plans: {},
  // Setup Center: steps you confirmed or skipped (dates), templates added, suggestions snoozed or turned off
  setup: { done: {}, skipped: {}, templates: {}, hints: {}, hidden: false },
  // Action Center: items you snoozed (until a date) or let go of (on a date); keys say what and when, so a new occurrence comes back
  actions: { snooze: {}, dismiss: {}, mute: {} },
  // Autopilot (Sprint 08): detectors you trust to apply their small internal changes by themselves (off until you choose)
  autopilot: { trust: {}, levels: {} },
  // Sprint 09: the server's background automation: pause all or one job; simulate (automatic runs only say what they'd do)
  automation: { paused: false, simulate: false, jobs: {} },
  // Ash AI: off, and nothing allowed, until you choose (server/assistant.mjs). Limits apply on the server.
  ai: { on: false, allow: {}, limits: { steps: 6, maxTokens: 4000, daily: 30, monthlyTokens: 1000000 }, log: true, memory: [] },
  // what you said about suggestions: dismissed, snoozed, useful or not relevant (with the numbers they had), and kinds switched off
  recs: { items: {}, off: {}, freq: {}, never: {}, learning: true },
  // Sprint 10 memory: kinds you let it draw from (finance, documents and private decisions only if you switch them on),
  // connections you said aren't related ("context|kind:id"), and records kept out of recall altogether ("kind:id")
  memory: { kinds: {}, hidden: [], restricted: [] },
  // Sprint 11: life modes you switch on yourself (modes.js); your changes per mode; suggestions you set aside for a day
  modes: { active: null, since: null, until: null, custom: {}, suggest: true, dismissed: {} },
  // Sprint 11 §6/§20: life analytics: saved reports and named periods of your life
  analytics: { saved: [], periods: [] },
  dashboards: [], // Sprint 11 §19: named dashboards beside the Overview (dashboards.js)
  fields: {}, // Sprint 11 §21: your own fields per record kind (customfields.js); the values live on each record (x)
  dataHealth: { dismissed: {} }, // Sprint 11 §23: issues you looked at and left as they are (key → the day you dismissed it)
  // Ash Inbox: your rules (WHEN the email matches → add or remove categories), people who are always
  // important, domains that mean business, categories of your own, and optional AI (off).
  mail: { rules: [], vip: [], businessDomains: [], categories: [], ai: { on: false, cats: {} }, signatures: {}, openMarksRead: true, compact: false, muted: [], prio: {} },
  // Sprint 12: weather from Open-Meteo, off until you switch it on (server/weather.mjs). home: a place you chose (rounded
  // coordinates), never your live location. units: "auto" follows your currency's country habit (US → °F).
  weather: { on: false, units: "auto", home: null },
  // Sprint 12: Opportunity Radar sources: RSS or Atom feeds you add yourself (server/radarfeeds.mjs). Items are only
  // ever suggestions you save or dismiss; nothing is bought, booked or signed up for.
  radar: { feeds: [], dismissed: {} },
};

/** Year plans: a theme, up to three words, up to six focus areas with an objective each, why, and a closing review. */
function cleanPlans(v) {
  if (!v || typeof v !== "object") return {};
  const out = {};
  for (const [y, p] of Object.entries(v).filter(([y]) => /^20\d\d$/.test(y)).sort().slice(-6)) {
    if (!p || typeof p !== "object") continue;
    const areas = GOAL_AREAS.map((a) => a.id);
    const objectives = {};
    if (p.objectives && typeof p.objectives === "object") for (const [a, t] of Object.entries(p.objectives)) if (areas.includes(a) && str(t, 300)) objectives[a] = str(t, 300);
    out[y] = {
      theme: str(p.theme, 120), words: strList(p.words, 30, 3) || [],
      focus: [...new Set((Array.isArray(p.focus) ? p.focus : []).filter((a) => areas.includes(a)))].slice(0, 6),
      objectives, why: str(p.why, 1000), review: str(p.review, 2000),
    };
  }
  return out;
}

const SETUP_ID = /^[a-z][\w:.-]{0,80}$/;
/** { id: "YYYY-MM-DD" } maps, keeping only well-formed ids and dates (newest `max`). */
function dateMap(v, max = 200) {
  if (!v || typeof v !== "object") return {};
  return Object.fromEntries(Object.entries(v).filter(([k, d]) => SETUP_ID.test(k) && DATE_RE.test(d)).sort((a, b) => a[1].localeCompare(b[1])).slice(-max));
}
/** Suggestions: snoozed until a date, or "never". */
function hintMap(v) {
  if (!v || typeof v !== "object") return {};
  return Object.fromEntries(Object.entries(v).filter(([k, d]) => SETUP_ID.test(k) && (d === "never" || DATE_RE.test(d))).slice(-300));
}

const TXN_KINDS = ["expense", "income", "transfer", "refund", "reimbursement", "payment"];
/** Import rules, saved CSV mappings, import history, dismissed recurring charges, scope and scenarios. */
function cleanWealthExtras(w) {
  const rules = (Array.isArray(w.rules) ? w.rules : []).filter((r) => r && typeof r.text === "string" && r.text.trim()).slice(0, 200).map((r) => ({
    id: str(r.id, 40) || newId("ru"), match: ["contains", "starts", "exact"].includes(r.match) ? r.match : "contains", text: str(r.text, 100),
    category: str(r.category, 60) || undefined, kind: TXN_KINDS.includes(r.kind) ? r.kind : undefined, rename: str(r.rename, 120) || undefined,
    exceptional: r.exceptional === true || undefined, on: r.on !== false,
  }));
  const mappings = {};
  if (w.mappings && typeof w.mappings === "object") for (const [sig, m] of Object.entries(w.mappings).slice(-40)) {
    if (!m || typeof m !== "object" || !m.map || typeof sig !== "string" || sig.length > 400) continue;
    const num = (v) => (Number.isInteger(v) && v >= 0 && v < 100 ? v : null);
    mappings[sig] = { name: str(m.name, 80), accountId: str(m.accountId, 60) || undefined, at: DATE_RE.test(m.at) ? m.at : undefined,
      map: { date: num(m.map.date), amount: num(m.map.amount), debit: num(m.map.debit), credit: num(m.map.credit), merchant: num(m.map.merchant), category: num(m.map.category),
        order: ["ymd", "mdy", "dmy"].includes(m.map.order) ? m.map.order : "ymd", header: m.map.header !== false, outIsPositive: m.map.outIsPositive === true, decimalComma: m.map.decimalComma === true } };
  }
  const imports = (Array.isArray(w.imports) ? w.imports : []).filter((x) => x && /^[\w-]{1,60}$/.test(x.id)).slice(-30).map((x) => ({
    id: x.id, file: str(x.file, 120), at: typeof x.at === "string" ? x.at.slice(0, 30) : undefined, accountId: str(x.accountId, 60) || undefined,
    n: Math.max(0, Math.round(Number(x.n)) || 0), skipped: Math.max(0, Math.round(Number(x.skipped)) || 0), from: DATE_RE.test(x.from) ? x.from : undefined, to: DATE_RE.test(x.to) ? x.to : undefined,
    rules: Math.max(0, Math.round(Number(x.rules)) || 0), history: Math.max(0, Math.round(Number(x.history)) || 0), transfers: Math.max(0, Math.round(Number(x.transfers)) || 0), refunds: Math.max(0, Math.round(Number(x.refunds)) || 0),
  }));
  const dismissed = {};
  if (w.dismissed && typeof w.dismissed === "object") for (const [k, v] of Object.entries(w.dismissed).slice(-300)) if (typeof k === "string" && k.length <= 80 && DATE_RE.test(v)) dismissed[k] = v;
  // money you expect (pay, a refund): shown as expected on the financial calendar, never as received
  const expected = (Array.isArray(w.expected) ? w.expected : []).filter((x) => x && DATE_RE.test(x.date) && Number(x.amount) > 0 && Number(x.amount) < 1e9).slice(-60)
    .map((x) => ({ date: x.date, title: str(x.title, 80) || "Expected income", amount: Math.round(Number(x.amount) * 100) / 100, kind: "income" }));
  return { rules, mappings, imports, dismissed, expected, includeBusiness: w.includeBusiness === true, scenarios: cleanScenarios(w.scenarios), largeAt: Number(w.largeAt) >= 1 && Number(w.largeAt) < 1e9 ? Math.round(Number(w.largeAt)) : 500 }; // largeAt: what counts as a large purchase (Sprint 10)
}
const SCEN_KEYS = { start: [-1e10, 1e10], income: [0, 1e8], business: [0, 1e8], spending: [0, 1e8], contribution: [0, 1e8], returnPct: [-20, 30], inflationPct: [-5, 30], years: [1, 60], purchase: [0, 1e10], purchaseYear: [0, 60], debt: [0, 1e10], debtRatePct: [0, 60], debtPayment: [0, 1e8] };
/** Your what-if numbers: three named scenarios of plain numbers (hypothetical, yours to change). */
function cleanScenarios(v) {
  if (!v || typeof v !== "object") return null;
  const out = {};
  for (const id of ["baseline", "conservative", "alternative"]) {
    const s = v[id];
    if (!s || typeof s !== "object") continue;
    out[id] = { name: str(s.name, 40) || id };
    for (const [k, [lo, hi]] of Object.entries(SCEN_KEYS)) { const n = Number(s[k]); if (s[k] !== "" && s[k] != null && Number.isFinite(n)) out[id][k] = Math.max(lo, Math.min(hi, n)); }
  }
  return Object.keys(out).length ? out : null;
}

/** Autopilot detectors whose changes are reversible organising of your own records: the only ones that may act by themselves. */
export const AP_TRUSTABLE = ["categorize", "subcharge", "tripexp"];
const strList = (v, max, n) => (Array.isArray(v) ? [...new Set(v.map((x) => str(x, max)).filter(Boolean))].slice(0, n) : null);

/** The HQ settings, checked; anything missing falls back to the default. */
/** Kinds of Action Center item that can be switched off as a whole. Safety items (refused edits, unconfirmed sends, broken connections) can't. */
export const MUTABLE = ["mail", "invite", "overlap", "stale", "uncat", "budget", "holdings", "map", "att", "doc", "return", "ap"];
/** The models Ask Ash can use (Anthropic's API names). The first is the default. */
export const ASK_MODELS = [
  { id: "claude-opus-5-5", label: "Claude Opus 5.5", note: "careful and thorough (default)" },
  { id: "claude-opus-5-6", label: "Claude Opus 5.6", note: "the newest Opus" },
  { id: "claude-sonnet-5-6", label: "Claude Sonnet 5.6", note: "faster, costs less" },
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5", note: "fastest, costs least" },
];
const intIn = (v, lo, hi, def) => (Number.isFinite(Number(v)) && v !== "" && v != null ? Math.max(lo, Math.min(hi, Math.round(Number(v)))) : def);
/** Travel settings: Travel Mode (presentation only; nothing it touches is overwritten). */
function cleanTravel(x) {
  const m = x?.mode;
  const mode = m && typeof m === "object" && ID_RE.test(m.tripId || "") ? { tripId: m.tripId, since: DATE_RE.test(m.since) ? m.since : null, overview: m.overview !== false, habits: m.habits !== false, quiet: m.quiet !== false, work: m.work !== false } : null;
  return { mode };
}

export function cleanHQ(raw) {
  const d = DEFAULT_HQ;
  const r = raw && typeof raw === "object" ? raw : {};
  const bool = (v, def) => (typeof v === "boolean" ? v : def);
  const time = r.time || {};
  const cats = Array.isArray(time.categories) ? time.categories.map((c) => c && { id: str(c.id, 40).toLowerCase().replace(/[^\w-]/g, "") || null, name: str(c.name, 40), group: ["work", "growth", "health", "personal"].includes(c.group) ? c.group : "personal", color: str(c.color, 20) || undefined, cls: TIME_CLASSES[c.cls] || c.cls === "none" ? c.cls : DEFAULT_TIME_CATEGORIES.find((x) => x.id === c.id)?.cls })
    .filter((c) => c && c.id && c.name).slice(0, 40) : null;
  const blocks = Array.isArray(time.blocks) ? time.blocks.filter((b) => b && TIME_RE.test(b.start) && TIME_RE.test(b.end) && b.start < b.end).slice(0, 40)
    .map((b) => ({ days: Array.isArray(b.days) ? [...new Set(b.days.map(Number).filter((x) => x >= 0 && x <= 6))] : [1, 2, 3, 4, 5], start: b.start, end: b.end, label: str(b.label, 60) || "Block", kind: ["work", "focus", "exercise", "break", "personal", "protected"].includes(b.kind) ? b.kind : "work" })) : null;
  const mind = r.mind || {};
  const prompts = mind.prompts && typeof mind.prompts === "object" ? { morning: strList(mind.prompts.morning, 300, 10) ?? d.mind.prompts.morning, evening: strList(mind.prompts.evening, 300, 10) ?? d.mind.prompts.evening } : d.mind.prompts;
  const w = r.wealth || {};
  // budgets keep their history: one entry per month a change took effect, the newest 120 kept
  const budgets = Array.isArray(w.budgets) ? w.budgets.filter((b) => b && DATE_RE.test(b.from) && b.amounts && typeof b.amounts === "object")
    .sort((a, b) => a.from.localeCompare(b.from)).slice(-120).map((b) => ({
      from: b.from, amounts: Object.fromEntries(Object.entries(b.amounts).map(([k, v]) => [str(k, 60), Math.round(Number(v) * 100) / 100]).filter(([k, v]) => k && Number.isFinite(v) && v >= 0)),
    })) : [];
  const fx = {};
  if (w.fx && typeof w.fx === "object") for (const [c, v] of Object.entries(w.fx)) if (/^[A-Z]{3}$/.test(c) && v && Number(v.rate) > 0) fx[c] = { rate: Number(v.rate), date: DATE_RE.test(v.date) ? v.date : null, source: str(v.source, 60) || "manual" };
  const ov = r.overview || {};
  const order = strList(ov.order, 30, 20)?.filter((x) => OVERVIEW_WIDGETS.includes(x));
  const cal = r.calendar?.show || {};
  const offsite = {};
  for (const g of Object.keys(SENSITIVE_GROUPS)) if (r.privacy?.offsite?.[g] === true) offsite[g] = true;
  const local = {};
  for (const g of Object.keys(SENSITIVE_GROUPS)) if (r.privacy?.local?.[g] === true) local[g] = true;
  const briefDepts = {};
  for (const id of DEPT_IDS) if (r.briefing?.depts?.[id] === false) briefDepts[id] = false;
  return {
    profile: { name: str(r.profile?.name, 40) },
    departments: Object.fromEntries(DEPT_IDS.map((id) => [id, id === "overview" || id === "health" ? true : bool(r.departments?.[id], true)])),
    overview: {
      order: order?.length ? [...order, ...OVERVIEW_WIDGETS.filter((x) => !order.includes(x))] : d.overview.order, hidden: (strList(ov.hidden, 30, 20) || []).filter((x) => OVERVIEW_WIDGETS.includes(x)),
      layouts: { desktop: cleanLayout(ov.layouts?.desktop), mobile: cleanLayout(ov.layouts?.mobile) },
      command: { today: ov.command?.today !== false, needs: ov.command?.needs !== false, week: ov.command?.week !== false },
      // Sprint 09: widgets grouped into collapsible department summaries ("depts"), or your own single grid ("grid")
      arrange: ov.arrange === "grid" ? "grid" : "depts",
      // the quick actions under the greeting (ids from R.quick; null = the recommended ones)
      quick: Array.isArray(ov.quick) ? [...new Set(ov.quick.map((x) => str(x, 40)).filter((x) => /^[\w-]{1,40}$/.test(x)))].slice(0, 8) : null,
    },
    time: {
      categories: cats?.length ? cats : d.time.categories,
      workDays: Array.isArray(time.workDays) ? [...new Set(time.workDays.map(Number).filter((x) => x >= 0 && x <= 6))].sort() : d.time.workDays,
      workStart: TIME_RE.test(time.workStart) ? time.workStart : d.time.workStart,
      workEnd: TIME_RE.test(time.workEnd) ? time.workEnd : d.time.workEnd,
      blocks: blocks ?? d.time.blocks,
      focusGoalMin: Math.max(0, Math.min(1440, Math.round(Number(time.focusGoalMin)) || 0)),
      // an hourly value you choose, only to put a price on reclaimed time (labelled as your assumption); 0 = none
      hourValue: Math.max(0, Math.min(100000, Math.round(Number(time.hourValue) * 100) / 100 || 0)),
      goalHours: Math.max(0, Math.min(168, Math.round(Number(time.goalHours) * 10) / 10 || 0)),
    },
    mind: {
      prompts, promptsOn: bool(mind.promptsOn, true), meditationGoalMin: Math.max(0, Math.min(10000, Math.round(Number(mind.meditationGoalMin)) || 0)),
      // your own journal templates: a name and its questions (entries keep the questions they were written with)
      templates: (Array.isArray(mind.templates) ? mind.templates : []).map((x) => x && { id: str(x.id, 40) || newId("jt"), name: str(x.name, 40), prompts: strList(x.prompts, 300, 12) || [] }).filter((x) => x && x.name && x.prompts.length).slice(0, 8),
      // optional reminders: a time ("21:00") or "" for none
      reminder: { journal: TIME_RE.test(mind.reminder?.journal) ? mind.reminder.journal : "", meditate: TIME_RE.test(mind.reminder?.meditate) ? mind.reminder.meditate : "" },
    },
    lifestyle: { areas: strList(r.lifestyle?.areas, 40, 40) || d.lifestyle.areas },
    wealth: {
      currency: /^[A-Z]{3}$/.test(w.currency) ? w.currency : "USD",
      spend: strList(w.spend, 60, 60) || d.wealth.spend, income: strList(w.income, 60, 30) || d.wealth.income, budgets, fx,
      ...cleanWealthExtras(w),
    },
    calendar: (() => {
      const from = Math.max(0, Math.min(20, Math.round(Number(r.calendar?.from)) || 0));
      const to = Math.max(from + 4, Math.min(24, Math.round(Number(r.calendar?.to)) || 24));
      const V = ["day", "3day", "week", "month", "agenda"];
      const view = { desktop: V.includes(r.calendar?.view?.desktop) ? r.calendar.view.desktop : "week", phone: V.includes(r.calendar?.view?.phone) ? r.calendar.view.phone : "agenda" };
      const c = r.calendar || {};
      return {
        show: Object.fromEntries(Object.keys(d.calendar.show).map((k) => [k, bool(cal[k], d.calendar.show[k])])), from, to, workweek: bool(c.workweek, false), view,
        density: ["compact", "cozy", "roomy"].includes(c.density) ? c.density : "cozy", colorBy: c.colorBy === "calendar" ? "calendar" : "category",
        allDayMax: intIn(c.allDayMax, 0, 20, 3), scope: ["all", "personal", "work", "specular"].includes(c.scope) ? c.scope : "all", shade: bool(c.shade, true),
        // Sprint 08: fit the hours to what's on (a range you chose before stays yours); templates; what counts as Specular
        auto: typeof c.auto === "boolean" ? c.auto : from === 0 && to === 24,
        templates: (Array.isArray(c.templates) ? c.templates : []).map((x) => ({ id: ID_RE.test(x?.id || "") ? x.id : `tp${Math.random().toString(36).slice(2, 9)}`, title: str(x?.title, 120), category: str(x?.category, 40) || undefined, dur: intIn(x?.dur, 5, 1439, 60), location: str(x?.location, 200) || undefined, notes: str(x?.notes, 500) || undefined })).filter((x) => x.title).slice(0, 30),
        specular: { keywords: (strList(c.specular?.keywords, 40, 20) || []), categories: (strList(c.specular?.categories, 40, 20) || []), calendars: (strList(c.specular?.calendars, 200, 20) || []) },
        // "show events named like this as…": a local layer for events that aren't yours to edit (never written to Google)
        rules: (Array.isArray(c.rules) ? c.rules : []).map((x) => ({ m: str(x?.m, 60), c: str(x?.c, 40) })).filter((x) => x.m && x.c).slice(0, 60),
      };
    })(),
    display: { clock: r.display?.clock === "24" ? "24" : "12" },
    privacy: { offsite, local, browserCopy: bool(r.privacy?.browserCopy, true), searchSensitive: bool(r.privacy?.searchSensitive, true), discreet: bool(r.privacy?.discreet, true) },
    briefing: {
      depts: briefDepts, evening: Math.max(12, Math.min(23, Math.round(Number(r.briefing?.evening)) || 16)),
      morningAt: TIME_RE.test(r.briefing?.morningAt || "") ? r.briefing.morningAt : "07:30", eveningAt: TIME_RE.test(r.briefing?.eveningAt || "") ? r.briefing.eveningAt : "19:00",
      weeklyDay: Number.isInteger(r.briefing?.weeklyDay) && r.briefing.weeklyDay >= 0 && r.briefing.weeklyDay <= 6 ? r.briefing.weeklyDay : 0, weeklyAt: TIME_RE.test(r.briefing?.weeklyAt || "") ? r.briefing.weeklyAt : "17:00",
      deliver: { morning: r.briefing?.deliver?.morning === true, evening: r.briefing?.deliver?.evening === true, weekly: r.briefing?.deliver?.weekly === true },
      detail: r.briefing?.detail === "full" ? "full" : "short",
    },
    lifemap: { hidden: (strList(r.lifemap?.hidden, 30, 20) || []).filter((x) => GOAL_AREAS.some((a) => a.id === x)) },
    travel: cleanTravel(r.travel),
    plans: cleanPlans(r.plans),
    setup: { done: dateMap(r.setup?.done), skipped: dateMap(r.setup?.skipped), templates: dateMap(r.setup?.templates, 50), hints: hintMap(r.setup?.hints), hidden: bool(r.setup?.hidden, false) },
    mail: cleanMail(r.mail),
    ai: {
      on: r.ai?.on === true, allow: Object.fromEntries(["time", "goals", "lifestyle", "travel", "finance", "mail"].filter((k) => r.ai?.allow?.[k] === true).map((k) => [k, true])),
      ...(ASK_MODELS.some((m) => m.id === r.ai?.model) || r.ai?.model === "claude-sonnet-5-5" ? { model: r.ai.model } : {}),
      limits: {
        steps: intIn(r.ai?.limits?.steps, 1, 6, 6), maxTokens: intIn(r.ai?.limits?.maxTokens, 500, 8000, 4000),
        daily: intIn(r.ai?.limits?.daily, 1, 500, 30), monthlyTokens: intIn(r.ai?.limits?.monthlyTokens, 10000, 50000000, 1000000),
      },
      log: r.ai?.log !== false,
      // notes you write for Ash to keep in mind (sent with each question while Ash is on; yours to edit or clear)
      memory: strList(r.ai?.memory, 300, 20) || [],
    },
    actions: (() => {
      const pick = (m) => { const out = {}; for (const [k, v] of Object.entries(m && typeof m === "object" ? m : {}).slice(-400)) if (typeof k === "string" && k.length <= 200 && DATE_RE.test(v)) out[k] = v; return out; };
      // mute: kinds of item you don't want here at all (calendar overlaps, budget alerts…), with the date you chose
      const mute = Object.fromEntries(Object.entries(r.actions?.mute && typeof r.actions.mute === "object" ? r.actions.mute : {}).filter(([k, v]) => MUTABLE.includes(k) && DATE_RE.test(v)));
      return { snooze: pick(r.actions?.snooze), dismiss: pick(r.actions?.dismiss), mute };
    })(),
    automation: {
      paused: r.automation?.paused === true, simulate: r.automation?.simulate === true,
      jobs: Object.fromEntries(Object.entries(r.automation?.jobs && typeof r.automation.jobs === "object" ? r.automation.jobs : {}).filter(([k]) => /^[a-z][a-z0-9-]{1,30}$/.test(k)).slice(0, 30).map(([k, v]) => [k, { paused: v?.paused === true }])),
    },
    // Autopilot: Sprint 08 trust switches (kept, read as "auto"), and Sprint 09 levels per detector. "auto" is only kept
    // for the trustable detectors; nothing is ever set to auto here by default.
    autopilot: {
      trust: Object.fromEntries(AP_TRUSTABLE.filter((k) => r.autopilot?.trust?.[k] === true).map((k) => [k, true])),
      levels: Object.fromEntries(Object.entries(r.autopilot?.levels && typeof r.autopilot.levels === "object" ? r.autopilot.levels : {})
        .filter(([k, v]) => /^[a-z]{2,20}$/.test(k) && ["off", "observe", "propose", "auto"].includes(v) && (v !== "auto" || AP_TRUSTABLE.includes(k))).slice(0, 60)),
    },
    modes: (() => {
      const m = r.modes || {};
      const id = (v) => (typeof v === "string" && MODES[v] ? v : null);
      const custom = {};
      for (const [k, v] of Object.entries(m.custom || {})) if (MODES[k] && v && typeof v === "object") custom[k] = { notify: ["all", "important", "critical"].includes(v.notify) ? v.notify : undefined, quick: strList(v.quick, 30, 8) || undefined, focus: (strList(v.focus, 20, 10) || []).filter((d) => DEPT_IDS.includes(d)) };
      const dismissed = {};
      for (const [k, v] of Object.entries(m.dismissed || {})) if (MODES[k] && DATE_RE.test(String(v))) dismissed[k] = v;
      return { active: id(m.active), since: m.active && typeof m.since === "string" && !Number.isNaN(Date.parse(m.since)) ? m.since : null, until: m.active && DATE_RE.test(String(m.until || "")) ? m.until : null, custom, suggest: m.suggest !== false, dismissed };
    })(),
    dataHealth: { dismissed: Object.fromEntries(Object.entries(r.dataHealth?.dismissed && typeof r.dataHealth.dismissed === "object" ? r.dataHealth.dismissed : {}).filter(([k, v]) => /^[a-z]+:[\w:|.\- ]{1,200}$/i.test(k) && DATE_RE.test(String(v))).slice(-1000)) },
    dashboards: cleanDashboards(r.dashboards),
    fields: cleanFieldDefs(r.fields, Object.keys(KINDS)),
    analytics: {
      saved: (Array.isArray(r.analytics?.saved) ? r.analytics.saved : []).slice(0, 40).map((x) => (x && typeof x === "object" ? {
        id: str(x.id, 40) || null, name: str(x.name, 80) || "Report", metrics: (strList(x.metrics, 40, 6) || []).filter((m) => /^[a-z]+\.[a-z]+$/.test(m)),
        kind: ["week", "month", "quarter", "year", "custom", "life"].includes(x.kind) ? x.kind : "month", vs: ["prev", "year", "none"].includes(x.vs) ? x.vs : "prev",
        a: DATE_RE.test(String(x.a || "")) ? x.a : null, b: DATE_RE.test(String(x.b || "")) ? x.b : null, viz: ["trend", "bars", "heatmap", "distribution"].includes(x.viz) ? x.viz : "trend", grain: ["auto", "day", "week", "month"].includes(x.grain) ? x.grain : "auto",
        every: ["weekly", "monthly"].includes(x.every) ? x.every : "", // Sprint 11: a notification when the period it covers is over
      } : null)).filter((x) => x && x.id && x.metrics.length),
      periods: (Array.isArray(r.analytics?.periods) ? r.analytics.periods : []).slice(0, 40).map((x) => (x && typeof x === "object" && DATE_RE.test(String(x.a || "")) && DATE_RE.test(String(x.b || "")) && x.a <= x.b ? { id: str(x.id, 40) || `lp${x.a}`, name: str(x.name, 80) || "A period", a: x.a, b: x.b } : null)).filter(Boolean),
    },
    memory: {
      kinds: Object.fromEntries(Object.entries(r.memory?.kinds || {}).filter(([k, v]) => /^[a-z]{2,20}$/.test(k) && typeof v === "boolean").slice(0, 80)),
      hidden: (strList(r.memory?.hidden, 200, 500) || []).filter((x) => /^[a-z]+:[^|]{1,160}\|[a-z]+:[\w-]{1,80}$/.test(x)),
      restricted: (strList(r.memory?.restricted, 100, 1000) || []).filter((x) => /^[a-z]+:[\w-]{1,80}$/.test(x)),
    },
    recs: (() => {
      // Sprint 11 §15.3: feedback is helpful (useful), not helpful, incorrect, not relevant, later, dismiss; per kind: less or more often, or never
      const items = {};
      for (const [id, v] of Object.entries(r.recs?.items || {}).slice(-300)) if (SETUP_ID.test(id) && v && ["dismissed", "snoozed", "useful", "irrelevant", "nothelpful", "incorrect"].includes(v.s)) items[id] = { s: v.s, sig: str(v.sig, 200), cat: str(v.cat, 20) || undefined, until: DATE_RE.test(v.until) ? v.until : undefined, at: DATE_RE.test(v.at) ? v.at : undefined };
      const off = {};
      for (const c of ["time", "wealth", "mind", "lifestyle", "goals", "health", "insights", "people", "travel"]) if (r.recs?.off?.[c] === true) off[c] = true;
      const freq = Object.fromEntries(Object.entries(r.recs?.freq && typeof r.recs.freq === "object" ? r.recs.freq : {}).filter(([k, v]) => SETUP_ID.test(k) && (v === "less" || v === "more")).slice(0, 60));
      const never = Object.fromEntries(Object.entries(r.recs?.never && typeof r.recs.never === "object" ? r.recs.never : {}).filter(([k, v]) => SETUP_ID.test(k) && v === true).slice(0, 60));
      return { items, off, freq, never, learning: r.recs?.learning !== false };
    })(),
    weather: cleanWeather(r.weather),
    radar: cleanRadar(r.radar),
  };
}

/** Sprint 12: a place's coordinates, rounded to 2 decimals (about a kilometre): enough for a forecast, no more. */
export const roundGeo = (v) => Math.round(Number(v) * 100) / 100;
function cleanWeather(w) {
  const x = w && typeof w === "object" ? w : {};
  const h = x.home && typeof x.home === "object" ? x.home : null;
  const ok = h && Number.isFinite(Number(h.lat)) && Number.isFinite(Number(h.lng)) && h.lat !== "" && h.lng !== "" && Math.abs(h.lat) <= 90 && Math.abs(h.lng) <= 180;
  return { on: x.on === true, units: ["auto", "metric", "imperial"].includes(x.units) ? x.units : "auto", home: ok ? { name: str(h.name, 120) || "Home", lat: roundGeo(h.lat), lng: roundGeo(h.lng) } : null };
}
export const RADAR_TYPES = ["travel", "event", "learning", "experience", "purchase", "release", "project", "finance", "social", "other"];
function cleanRadar(v) {
  const feeds = [];
  for (const f of Array.isArray(v?.feeds) ? v.feeds.slice(0, 20) : []) {
    const url = str(f?.url, 500);
    if (!/^https:\/\/[^\s/?#]+\.[^\s/?#]+/i.test(url) || feeds.some((x) => x.url === url)) continue;
    feeds.push({ id: /^rf[a-z0-9]{4,20}$/.test(f.id) ? f.id : `rf${newId("x").replace(/[^a-z0-9]/g, "").slice(-10) || "0000"}`, name: str(f.name, 80) || new URL(url).hostname, url, type: RADAR_TYPES.includes(f.type) ? f.type : "other", on: f.on !== false, keywords: strList(f.keywords, 40, 10) || [] });
  }
  // items you set aside ("feed:<feedId>:<itemId>" → the day), newest 500, so they don't come back
  const dismissed = Object.fromEntries(Object.entries(v?.dismissed && typeof v.dismissed === "object" ? v.dismissed : {}).filter(([k, d]) => /^feed:rf[a-z0-9]{4,20}:[a-z0-9]{1,12}$/.test(k) && DATE_RE.test(d)).sort((a, b) => a[1].localeCompare(b[1])).slice(-500));
  return { feeds, dismissed };
}

/* Ash Inbox settings: see DEFAULT_HQ.mail. Rule conditions are plain text; categories must exist. */
const MAIL_BASE_CATS = ["action", "important", "awaiting", "business", "personal", "finance", "receipts", "travel", "appointments", "documents", "newsletters", "notifications", "low", "spam"];
const EMAIL_RE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const DOMAIN_RE = /^[a-z0-9.-]+\.[a-z]{2,}$/;
export function cleanMail(m) {
  const x = m && typeof m === "object" ? m : {};
  const categories = [];
  for (const c of Array.isArray(x.categories) ? x.categories.slice(0, 30) : []) {
    const name = str(c?.name, 40);
    const id = /^u[a-z0-9]{2,20}$/.test(c?.id) ? c.id : null;
    if (name && id && !categories.some((y) => y.id === id)) categories.push({ id, name });
  }
  const known = new Set([...MAIL_BASE_CATS, ...categories.map((c) => c.id)]);
  const cats = (v) => (Array.isArray(v) ? [...new Set(v.filter((c) => known.has(c)))].slice(0, 10) : []);
  const rules = [];
  for (const r of Array.isArray(x.rules) ? x.rules.slice(0, 200) : []) {
    const w = r?.when || {};
    const when = {};
    for (const k of ["from", "domain", "acct", "subject", "words", "label"]) { const v = str(w[k], 200); if (v) when[k] = v; }
    if (w.attach === true) when.attach = true;
    if (w.contact === true || w.contact === false) when.contact = w.contact;
    const then = { add: cats(r?.then?.add), remove: cats(r?.then?.remove) };
    if (!Object.keys(when).length || (!then.add.length && !then.remove.length)) continue;
    rules.push({ id: /^r[\w-]{2,40}$/.test(r?.id) ? r.id : `r${Math.random().toString(36).slice(2, 9)}`, name: str(r?.name, 80) || "Untitled rule", on: r?.on !== false, when, then });
  }
  const list = (v, re, max) => [...new Set((Array.isArray(v) ? v : []).map((e) => String(e || "").trim().toLowerCase()).filter((e) => re.test(e)))].slice(0, max);
  const aiCats = {};
  for (const c of ["personal", "business", "newsletters", "notifications", "receipts", "travel", "appointments"]) if (x.ai?.cats?.[c] === true) aiCats[c] = true;
  const signatures = {};
  for (const [k, v] of Object.entries(x.signatures || {}).slice(0, 20)) if (/^c[0-9a-f]{8}$/.test(k) && str(v, 2000)) signatures[k] = str(v, 2000);
  // Sprint 11 §8: senders you asked to see less of, and your own priority for a conversation (a correction, always shown as yours)
  const prio = Object.fromEntries(Object.entries(x.prio && typeof x.prio === "object" ? x.prio : {}).filter(([k, v]) => /^c[0-9a-f]{8}:[\w-]{1,80}$/.test(k) && (v === "high" || v === "low")).slice(-500));
  return { rules, vip: list(x.vip, EMAIL_RE, 200), businessDomains: list(x.businessDomains, DOMAIN_RE, 50), categories, ai: { on: x.ai?.on === true, cats: aiCats }, signatures, openMarksRead: x.openMarksRead !== false, compact: x.compact === true, muted: list(x.muted, EMAIL_RE, 300), prio };
}

/** The HQ settings in force. */
/** HQ settings in force. Keys a newer version added (and an older server hasn't stored yet) come from the defaults. */
const filled = new WeakMap();
export const hqOf = (state) => {
  const hq = state?.hq;
  if (!hq) return DEFAULT_HQ;
  let f = filled.get(hq);
  if (!f) { f = Object.keys(DEFAULT_HQ).every((k) => k in hq) ? hq : { ...DEFAULT_HQ, ...hq }; filled.set(hq, f); }
  return f;
};

/**
 * Sprint 12: settings as they may be saved: anything that points at a sample record (id "demo_…", only ever shown in
 * sample mode and never saved) is left out, so the real settings never hold a reference to a record that doesn't
 * exist. Settings name records (Travel Mode's trip, an import's account, a dashboard widget) or keys built from them
 * ("sub:demo_s1", "stale:a_1,demo_a2:2027-01", "att:time:demo_t1:Call the bank"). A key, a value, or a list entry
 * holding one is dropped. Keys are made by the app, so "demo_" at the start or after any separator is enough; a value
 * must also look like an id (no spaces), so words you typed ("a demo_ in the middle") are kept. Used before settings
 * are sent (saveHQ) and again by the server before they're stored.
 */
const SAMPLE_REF = /(^|[^\w])demo_/;
const keyNamesSample = (k) => SAMPLE_REF.test(k);
const namesSample = (v) => typeof v === "string" && SAMPLE_REF.test(v) && !/\s/.test(v);
const holdsSample = (v) => namesSample(v) || (!!v && typeof v === "object" && !Array.isArray(v) && Object.values(v).some(namesSample));
export function withoutSamples(v) {
  if (Array.isArray(v)) return v.filter((x) => !holdsSample(x)).map(withoutSamples);
  if (!v || typeof v !== "object") return v;
  const out = {};
  for (const [k, x] of Object.entries(v)) if (!keyNamesSample(k) && !namesSample(x)) out[k] = withoutSamples(x);
  return out;
}
