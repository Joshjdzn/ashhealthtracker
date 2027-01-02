/* ──────────────────────────────────────────────────────────────────────────
   Sprint 10: Ecosystem Bridge v1, the contract between three independent apps:
     ash-hq (this one), specular-hq (business), entertainment-os (media).
   Each keeps its own database, sign-in, encryption and backups. They talk
   only through versioned HTTPS APIs with scoped, revocable keys, and every
   category of data is off until the owner switches it on, in the app the
   data comes from (the source enforces what leaves it).

   This module is pure and shared: the server (routes, sync, publishing), the
   page (Ecosystem section) and the tests use the same definitions. The
   machine-readable copies in docs/ecosystem/ (OpenAPI, JSON Schemas,
   fixtures) are generated from it by scripts/ecosystem-spec.mjs, and a test
   fails if they drift.
   ────────────────────────────────────────────────────────────────────────── */

export const CONTRACT = "ecosystem-bridge/1";
export const SCHEMA_VERSION = 1;
export const SUPPORTED_VERSIONS = [1];
export const SELF = "ash-hq";
export const MAX_PAGE = 200;

export const APPS = {
  "ash-hq": { name: "Ash HQ", role: "Personal life: time, health, money, travel, people (private by default)" },
  "specular-hq": { name: "Specular HQ", role: "Business and workflow: projects, deadlines, production, company metrics" },
  "entertainment-os": { name: "Entertainment OS", role: "Entertainment: watching, gaming, reading, releases, discovery" },
};
export const APP_IDS = Object.keys(APPS);
export const PEERS = APP_IDS.filter((a) => a !== SELF);

/* ── payload schemas (a small, strict JSON Schema subset) ─────────────── */
const str = (max = 200, extra = {}) => ({ type: "string", maxLength: max, ...extra });
const date = { type: "string", format: "date" }; // YYYY-MM-DD, a calendar date with no zone
const dateTime = { type: "string", format: "date-time" }; // an instant, ISO 8601 with Z or an offset
const hhmm = { type: "string", pattern: "^([01]\\d|2[0-3]):[0-5]\\d$" };
const month = { type: "string", pattern: "^\\d{4}-(0[1-9]|1[0-2])$" };
const int = (min = 0, max = 1e9) => ({ type: "integer", minimum: min, maximum: max });
const minor = { type: "integer", minimum: -1e13, maximum: 1e13 }; // money in minor units (cents): never floats
const currency = { type: "string", pattern: "^[A-Z]{3}$" };
const link = { type: "string", format: "uri", pattern: "^https://", maxLength: 500 }; // a deep link back to the source app
const obj = (props, required = []) => ({ type: "object", properties: props, required, additionalProperties: false });
const kindMedia = { enum: ["movie", "show", "season", "episode", "game", "book", "album", "podcast", "other"] };

export const SCHEMAS = {
  // Specular HQ → Ash HQ
  deadline: obj({ title: str(), due: date, dueTime: hhmm, tz: str(60), project: str(120), priority: { enum: ["low", "medium", "high", "urgent"] }, status: { enum: ["open", "done", "cancelled"] }, url: link }, ["title", "due"]),
  meeting: obj({ title: str(), start: dateTime, end: dateTime, allDay: { type: "boolean" }, tz: str(60), project: str(120), status: { enum: ["confirmed", "tentative", "cancelled"] }, url: link }, ["title", "start", "end"]),
  workload: obj({ weekStart: date, plannedMinutes: int(0, 10080), capacityMinutes: int(0, 10080), openTasks: int(0, 100000), label: str(120) }, ["weekStart", "plannedMinutes"]),
  task: obj({ title: str(), due: date, status: { enum: ["open", "done", "cancelled"] }, priority: { enum: ["low", "medium", "high", "urgent"] }, estimateMin: int(0, 100000), project: str(120), url: link }, ["title", "status"]),
  production: obj({ title: str(), date, kind: str(60), note: str(500), url: link }, ["title", "date"]),
  forecast: obj({ weekStart: date, forecastMinutes: int(0, 10080), confidence: { enum: ["low", "medium", "high"] } }, ["weekStart", "forecastMinutes"]),
  metric: obj({ name: str(120), period: str(10), value: { type: "number", minimum: -1e12, maximum: 1e12 }, unit: str(20), note: str(300) }, ["name", "period", "value", "unit"]),
  revenue: obj({ period: month, amountMinor: minor, currency, note: str(300) }, ["period", "amountMinor", "currency"]),
  income: obj({ date, amountMinor: minor, currency, kind: { enum: ["distribution", "salary", "reimbursement", "other"] }, status: { enum: ["expected", "paid"] }, note: str(300) }, ["date", "amountMinor", "currency", "kind", "status"]),
  alert: obj({ title: str(), severity: { enum: ["info", "warning", "critical"] }, at: dateTime, url: link }, ["title", "severity", "at"]),
  commitment: obj({ title: str(), date, time: hhmm, durationMin: int(0, 1440), tz: str(60), url: link }, ["title", "date"]),
  availreq: obj({ title: str(), start: dateTime, end: dateTime, required: { type: "boolean" } }, ["title", "start", "end"]),
  // Entertainment OS → Ash HQ
  activity: obj({ kind: { enum: ["watch", "game", "read", "listen"] }, title: str(), start: dateTime, minutes: int(0, 1440), completed: { type: "boolean" }, url: link }, ["kind", "title", "start", "minutes"]),
  enttime: obj({ date, minutes: int(0, 1440), kind: { enum: ["watch", "game", "read", "listen", "other"] } }, ["date", "minutes"]),
  release: obj({ title: str(), date, kind: kindMedia, franchise: str(120), url: link }, ["title", "date", "kind"]),
  series: obj({ title: str(), kind: kindMedia, progress: str(80), nextDate: date, url: link }, ["title", "kind"]),
  planned: obj({ title: str(), kind: kindMedia, date, minutes: int(0, 1440), url: link }, ["title", "kind"]),
  genre: obj({ name: str(80), weight: { type: "number", minimum: 0, maximum: 1 } }, ["name"]),
  watchlist: obj({ title: str(), kind: kindMedia, addedAt: date, url: link }, ["title", "kind"]),
  completed: obj({ title: str(), kind: kindMedia, completedAt: date, rating: { type: "number", minimum: 0, maximum: 10 }, url: link }, ["title", "kind", "completedAt"]),
  interest: obj({ name: str(80) }, ["name"]),
  entgoal: obj({ title: str(), target: int(0, 100000), progress: int(0, 100000), unit: str(30), period: { enum: ["week", "month", "year"] } }, ["title", "target", "unit", "period"]),
  // Ash HQ → Specular HQ (availability only: no titles, reasons, places or people)
  busy: obj({ start: dateTime, end: dateTime, allDay: { type: "boolean" } }, ["start", "end"]),
  unavailable: obj({ startDate: date, endDate: date }, ["startDate", "endDate"]),
  travelrestrict: obj({ startDate: date, endDate: date, availability: { enum: ["none", "limited"] } }, ["startDate", "endDate", "availability"]),
  vacation: obj({ startDate: date, endDate: date }, ["startDate", "endDate"]),
  schedprefs: obj({ workdays: { type: "array", maxItems: 7, items: int(0, 6) }, workStart: hhmm, workEnd: hhmm, tz: str(60) }, ["workdays"]),
  capacity: obj({ weekStart: date, availableMinutes: int(0, 10080) }, ["weekStart", "availableMinutes"]),
  // Ash HQ → Entertainment OS
  leisure: obj({ start: dateTime, end: dateTime }, ["start", "end"]),
  entwindow: obj({ weekday: int(0, 6), start: hhmm, end: hhmm }, ["weekday", "start", "end"]),
  socialplan: obj({ title: str(80), date, time: hhmm, durationMin: int(0, 1440) }, ["title", "date"]),
};

/* ── categories: what can flow, in which direction, and what Ash does with it ─ */
const C = (from, to, label, type, use, extra = {}) => ({ from, to, label, type, use, ...extra });
export const CATEGORIES = {
  "business.deadlines": C("specular-hq", "ash-hq", "Upcoming business deadlines", "deadline", "Calendar layer, planning, briefings, overcommitment"),
  "business.meetings": C("specular-hq", "ash-hq", "Important meetings", "meeting", "Calendar layer, time planning, travel preparation"),
  "business.workload": C("specular-hq", "ash-hq", "Your personal workload", "workload", "Work-life balance, weekly planning"),
  "business.tasks": C("specular-hq", "ash-hq", "Tasks assigned to you", "task", "Shown read-only; they stay in Specular HQ"),
  "business.production": C("specular-hq", "ash-hq", "Upcoming production requirements", "production", "Calendar and travel preparation"),
  "business.forecast": C("specular-hq", "ash-hq", "Workload forecasts", "forecast", "Planning and overcommitment checks"),
  "business.metrics": C("specular-hq", "ash-hq", "Selected company metrics", "metric", "Overview and reviews (only the metrics you pick there)"),
  "business.revenue": C("specular-hq", "ash-hq", "Selected revenue summaries", "revenue", "Financial summaries, labelled as business"),
  "business.income": C("specular-hq", "ash-hq", "Approved business income and distributions", "income", "Expected income in Wealth, kept apart from bank transactions", { sensitive: "finance" }),
  "business.alerts": C("specular-hq", "ash-hq", "Important operational alerts", "alert", "Action Center"),
  "business.commitments": C("specular-hq", "ash-hq", "Personal commitments for Specular", "commitment", "Calendar, briefings"),
  "business.availability": C("specular-hq", "ash-hq", "Business availability requirements", "availreq", "Planning and travel preparation"),
  "entertainment.activity": C("entertainment-os", "ash-hq", "Watching, gaming and reading activity", "activity", "Leisure time, weekly reviews, time analysis"),
  "entertainment.time": C("entertainment-os", "ash-hq", "Entertainment time per day", "enttime", "Life balance and the 168-hour week"),
  "entertainment.releases": C("entertainment-os", "ash-hq", "Upcoming releases", "release", "Leisure planning, Opportunity Radar"),
  "entertainment.active": C("entertainment-os", "ash-hq", "Series you're in the middle of", "series", "Leisure planning"),
  "entertainment.planned": C("entertainment-os", "ash-hq", "Planned entertainment", "planned", "Scheduling into free time"),
  "entertainment.genres": C("entertainment-os", "ash-hq", "Favourite genres", "genre", "Personal interests"),
  "entertainment.watchlists": C("entertainment-os", "ash-hq", "Selected watchlists", "watchlist", "Leisure planning"),
  "entertainment.completed": C("entertainment-os", "ash-hq", "Completed entertainment", "completed", "Personal memory, annual retrospectives"),
  "entertainment.interests": C("entertainment-os", "ash-hq", "Personal interests", "interest", "Interests and Opportunity Radar"),
  "entertainment.goals": C("entertainment-os", "ash-hq", "Entertainment goals", "entgoal", "Goals"),
  "personal.availability": C("ash-hq", "specular-hq", "Busy times (no titles, reasons or places)", "busy", "Specular schedules around you"),
  "personal.unavailable": C("ash-hq", "specular-hq", "Days you're unavailable (no reason)", "unavailable", "Specular schedules around you"),
  "personal.travel": C("ash-hq", "specular-hq", "Travel-related work limits (dates only, never where)", "travelrestrict", "Specular knows when you're away"),
  "personal.vacation": C("ash-hq", "specular-hq", "Vacation dates", "vacation", "Specular plans around your time off"),
  "personal.workprefs": C("ash-hq", "specular-hq", "Working days and hours", "schedprefs", "Specular suggests times inside them"),
  "personal.capacity": C("ash-hq", "specular-hq", "Your weekly work capacity", "capacity", "Specular's workload planning"),
  "personal.leisure": C("ash-hq", "entertainment-os", "Free time for entertainment", "leisure", "Entertainment OS suggests what fits"),
  "personal.entwindows": C("ash-hq", "entertainment-os", "Preferred entertainment windows", "entwindow", "Entertainment OS schedules releases and sessions"),
  "personal.interests": C("ash-hq", "entertainment-os", "Selected personal interests", "interest", "Discovery in Entertainment OS"),
  "personal.entgoals": C("ash-hq", "entertainment-os", "Entertainment-related goals", "entgoal", "Entertainment OS tracks them"),
  "personal.socialplans": C("ash-hq", "entertainment-os", "Approved social entertainment plans (no names)", "socialplan", "Entertainment OS prepares for them"),
  "personal.entprefs": C("ash-hq", "entertainment-os", "General scheduling preferences", "schedprefs", "Entertainment OS schedules sensibly"),
};
/** Categories for the Specular HQ ↔ Entertainment OS link (implemented in those apps; listed so names stay shared). */
export const PEER_CONVENTIONS = {
  "media.franchise": "Franchise research (public franchise metadata only)",
  "media.trends": "Entertainment trends (aggregate, public)",
  "media.releases": "Relevant release calendars",
  "media.priorities": "Approved content research priorities",
  "media.metadata": "Shared public franchise metadata",
};
/** Never leaves Ash HQ through the bridge, whatever a peer asks for (checked when building payloads and in tests). */
export const NEVER_SHARED = ["health", "people", "relationships", "location", "journal", "finance", "documents", "communications", "calendar titles and notes", "private records"];

export const categoriesFrom = (app) => Object.keys(CATEGORIES).filter((c) => CATEGORIES[c].from === app);
export const categoriesTo = (app) => Object.keys(CATEGORIES).filter((c) => CATEGORIES[c].to === app);
export const OUTBOUND = (peer) => Object.keys(CATEGORIES).filter((c) => CATEGORIES[c].from === SELF && CATEGORIES[c].to === peer);
export const INBOUND = (peer) => Object.keys(CATEGORIES).filter((c) => CATEGORIES[c].from === peer && CATEGORIES[c].to === SELF);

/* ── validation ───────────────────────────────────────────────────────── */
const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const DT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/;
const realDate = (s) => DATE_RE.test(s) && new Date(`${s}T12:00:00Z`).toISOString().slice(0, 10) === s;

/** Check a value against a schema. → [] when valid, else ["path: problem", …] (at most 20). */
export function validate(schema, value, path = "$", out = []) {
  if (out.length >= 20) return out;
  if (schema.enum) { if (!schema.enum.includes(value)) out.push(`${path}: not one of ${schema.enum.join(", ")}`); return out; }
  switch (schema.type) {
    case "object": {
      if (!value || typeof value !== "object" || Array.isArray(value)) { out.push(`${path}: not an object`); return out; }
      for (const k of schema.required || []) if (value[k] === undefined) out.push(`${path}.${k}: missing`);
      for (const [k, v] of Object.entries(value)) {
        const s = schema.properties?.[k];
        if (!s) { if (schema.additionalProperties === false) out.push(`${path}.${k}: not allowed`); continue; }
        if (v === null && !(schema.nullable || []).includes(k)) { out.push(`${path}.${k}: null`); continue; }
        if (v !== null) validate(s, v, `${path}.${k}`, out);
      }
      return out;
    }
    case "array":
      if (!Array.isArray(value)) { out.push(`${path}: not a list`); return out; }
      if (schema.maxItems != null && value.length > schema.maxItems) out.push(`${path}: more than ${schema.maxItems}`);
      value.forEach((v, i) => validate(schema.items, v, `${path}[${i}]`, out));
      return out;
    case "string":
      if (typeof value !== "string") { out.push(`${path}: not text`); return out; }
      if (schema.maxLength != null && value.length > schema.maxLength) out.push(`${path}: longer than ${schema.maxLength}`);
      if (schema.pattern && !new RegExp(schema.pattern).test(value)) out.push(`${path}: wrong format`);
      if (schema.format === "date" && !realDate(value)) out.push(`${path}: not a date (YYYY-MM-DD)`);
      if (schema.format === "date-time" && (!DT_RE.test(value) || Number.isNaN(Date.parse(value)))) out.push(`${path}: not an instant with a zone`);
      if (schema.format === "uri") { try { new URL(value); } catch { out.push(`${path}: not a link`); } }
      return out;
    case "integer":
      if (!Number.isInteger(value)) { out.push(`${path}: not a whole number`); return out; }
    // falls through
    case "number":
      if (typeof value !== "number" || !Number.isFinite(value)) { out.push(`${path}: not a number`); return out; }
      if (schema.minimum != null && value < schema.minimum) out.push(`${path}: below ${schema.minimum}`);
      if (schema.maximum != null && value > schema.maximum) out.push(`${path}: above ${schema.maximum}`);
      return out;
    case "boolean":
      if (typeof value !== "boolean") out.push(`${path}: not true/false`);
      return out;
    default:
      return out;
  }
}

export const ENVELOPE = {
  type: "object", additionalProperties: false, nullable: ["payload"],
  required: ["schema", "source", "eventId", "recordId", "type", "category", "rev", "op", "at", "cursor", "payload"],
  properties: {
    schema: { enum: [CONTRACT] },
    source: { enum: APP_IDS },
    eventId: { type: "string", pattern: "^[A-Za-z0-9_.:-]{6,120}$" },
    recordId: { type: "string", pattern: "^[A-Za-z0-9_.:-]{1,120}$" },
    type: { enum: Object.keys(SCHEMAS) },
    category: { type: "string", pattern: "^[a-z]+\\.[a-z]+$", maxLength: 60 },
    rev: { type: "integer", minimum: 1, maximum: 9007199254740991 },
    op: { enum: ["create", "update", "delete"] },
    at: dateTime,
    cursor: { type: "string", pattern: "^[A-Za-z0-9_.:-]{1,120}$" },
    payload: { type: "object" },
  },
};

/**
 * Check one received envelope against the contract, the category table and its payload schema.
 * → { ok: true } | { ok: false, why: [...] }. expectFrom: the app we pulled from (a peer can't speak for another).
 */
export function checkEnvelope(e, { expectFrom = null } = {}) {
  const why = validate(ENVELOPE, e);
  if (why.length) return { ok: false, why };
  const cat = CATEGORIES[e.category];
  if (!cat) return { ok: false, why: [`$.category: unknown (${e.category})`] };
  if (cat.type !== e.type) return { ok: false, why: [`$.type: ${e.type} isn't what ${e.category} carries (${cat.type})`] };
  if (cat.from !== e.source) return { ok: false, why: [`$.source: ${e.source} can't send ${e.category}`] };
  if (expectFrom && e.source !== expectFrom) return { ok: false, why: [`$.source: pulled from ${expectFrom} but says ${e.source}`] };
  if (e.op === "delete") return e.payload === null ? { ok: true } : { ok: false, why: ["$.payload: a delete carries no payload"] };
  if (e.payload === null) return { ok: false, why: ["$.payload: missing"] };
  const p = validate(SCHEMAS[e.type], e.payload, "$.payload");
  return p.length ? { ok: false, why: p } : { ok: true };
}

/**
 * Sprint 11 §24.1: the contract checks run against a connected app (server/ecosystem.mjs verify), in order.
 * Each ends pass, fail, warn or untested (with why); a summary never calls an app compatible unless it ran.
 */
export const VERIFY_CHECKS = [
  ["reach", "Reachable, and its health route names this contract"],
  ["authRequired", "Refuses a wrong key"],
  ["authKey", "Accepts the key it gave Ash HQ"],
  ["appId", "Says it is the app you connected"],
  ["contract", "Speaks this contract"],
  ["versions", "Shares a version with Ash HQ"],
  ["scopes", "Offers only categories it may send"],
  ["envelope", "Events match the envelope and their schemas"],
  ["schemaVersion", "States the schema version"],
  ["snapshot", "Starting from zero gives a snapshot of current records"],
  ["cursor", "Cursors move forward without repeats"],
  ["pagination", "Pages through more than one page"],
  ["deletions", "Deletions carry no payload"],
  ["errors", "Unknown routes answer 404 with a JSON error"],
  ["retry", "Says when to retry after asking to slow down"],
];
/** → { pass, fail, warn, untested, verdict: "not-run" | "problems" | "works-with-gaps" | "all-passed" } */
export function verifySummary(checks) {
  const n = { pass: 0, fail: 0, warn: 0, untested: 0 };
  for (const c of checks || []) if (n[c.state] != null) n[c.state]++;
  const ran = n.pass + n.fail + n.warn;
  const verdict = !ran ? "not-run" : n.fail ? "problems" : n.warn || n.untested ? "works-with-gaps" : "all-passed";
  return { ...n, verdict };
}

/** Version negotiation: the highest version both sides speak, or null (with why). */
export function negotiate(caps) {
  if (!caps || caps.contract !== CONTRACT && !String(caps.contract || "").startsWith("ecosystem-bridge/")) return { ok: false, why: "Not an Ecosystem Bridge app" };
  if (!APP_IDS.includes(caps.app)) return { ok: false, why: `Unknown app id "${caps.app}"` };
  const theirs = Array.isArray(caps.versions) ? caps.versions.filter(Number.isInteger) : [];
  const both = SUPPORTED_VERSIONS.filter((v) => theirs.includes(v));
  if (!both.length) return { ok: false, why: `It speaks versions ${theirs.join(", ") || "none"}; Ash HQ speaks ${SUPPORTED_VERSIONS.join(", ")}` };
  const unknown = [...(caps.offers || []), ...(caps.accepts || [])].filter((c) => !CATEGORIES[c] && !PEER_CONVENTIONS[c]);
  return { ok: true, version: Math.max(...both), unknown };
}

/* ── building what Ash HQ shares (pure; the server feeds it records) ───── */
const pad = (n) => String(n).padStart(2, "0");
const isoAt = (d, hm, offsetMin = 0) => { const [h, m] = (hm || "00:00").split(":").map(Number); return new Date(Date.parse(`${d}T${pad(h)}:${pad(m)}:00Z`) - offsetMin * 60_000).toISOString(); };
const addDays = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/**
 * Ash HQ's outbound items for one category, from its own records only. Never titles, notes, places, people,
 * reasons, amounts or anything from a private group. Bridged records (received from another app) are never sent
 * back out (no loops). → [{ recordId, type, payload }]
 * data: { events, trips, plans, hq, today, tzOffsetMin(date) → minutes ahead of UTC, busy (precomputed) }
 */
/** Trip purposes that count as time off (a business trip is travel, not a vacation). */
export const VACATION_PURPOSES = ["leisure", "family", "romantic", "adventure", "event"];

export function outboundItems(category, data) {
  const { events = [], trips = [], today, hq = {}, offset = () => 0, days = 60 } = data;
  const until = addDays(today, days);
  const mine = (r) => r && !r.archived && r.source !== "external" && !r.bridged; // own records only
  switch (category) {
    case "personal.availability": {
      const out = [];
      for (const ev of events) {
        if (!mine(ev) || ev.status === "cancelled" || ev.transparent || !ev.start || ev.start > until || (ev.end || ev.start) < today) continue;
        if (ev.allDay || !ev.startTime) { out.push({ recordId: `busy-${ev.id}`, type: "busy", payload: { start: isoAt(ev.start, "00:00", offset(ev.start)), end: isoAt(addDays(ev.end && ev.end > ev.start ? ev.end : ev.start, 1), "00:00", offset(ev.start)), allDay: true } }); continue; }
        const endDay = ev.end || ev.start;
        let end = isoAt(endDay, ev.endTime || ev.startTime, offset(endDay));
        const start = isoAt(ev.start, ev.startTime, offset(ev.start));
        if (end <= start) end = new Date(Date.parse(start) + 60 * 60_000).toISOString();
        out.push({ recordId: `busy-${ev.id}`, type: "busy", payload: { start, end, allDay: false } });
      }
      return out;
    }
    // Sprint 12 (found by the Specular interoperability run): these read fields trips don't have (kind, workWhileAway),
    // so vacations were never shared. Trips have a purpose: a business trip means limited availability, the rest none;
    // a leisure, family, romantic, adventure or event trip is a vacation. Only dates ever leave.
    case "personal.travel":
      return trips.filter((t) => mine(t) && t.start && t.end && t.end >= today && ["planned", "booked", "active"].includes(t.status)).map((t) => ({ recordId: `away-${t.id}`, type: "travelrestrict", payload: { startDate: t.start, endDate: t.end, availability: t.purpose === "business" ? "limited" : "none" } }));
    case "personal.vacation":
      return trips.filter((t) => mine(t) && t.start && t.end && t.end >= today && VACATION_PURPOSES.includes(t.purpose) && t.status !== "cancelled").map((t) => ({ recordId: `vac-${t.id}`, type: "vacation", payload: { startDate: t.start, endDate: t.end } }));
    case "personal.unavailable":
      return (data.plans || []).filter((p) => mine(p) && p.scope === "day" && p.off && p.date >= today && p.date <= until).map((p) => ({ recordId: `off-${p.id}`, type: "unavailable", payload: { startDate: p.date, endDate: p.date } }));
    case "personal.workprefs":
    case "personal.entprefs": {
      const w = hq.time?.workday || {};
      const p = { workdays: Array.isArray(w.days) ? w.days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6) : [1, 2, 3, 4, 5] };
      if (/^\d{2}:\d{2}$/.test(w.start || "")) p.workStart = w.start;
      if (/^\d{2}:\d{2}$/.test(w.end || "")) p.workEnd = w.end;
      if (data.tz) p.tz = String(data.tz).slice(0, 60);
      return [{ recordId: category === "personal.workprefs" ? "workprefs" : "entprefs", type: "schedprefs", payload: p }];
    }
    case "personal.capacity": {
      const cap = hq.ecosystem?.capacity;
      if (!Number.isInteger(cap?.weekly)) return [];
      const monday = (() => { const d = new Date(`${today}T12:00:00Z`); const wd = (d.getUTCDay() + 6) % 7; return addDays(today, -wd); })();
      return [0, 1, 2, 3].map((i) => ({ recordId: `cap-${addDays(monday, i * 7)}`, type: "capacity", payload: { weekStart: addDays(monday, i * 7), availableMinutes: Math.max(0, Math.min(10080, cap.weekly)) } }));
    }
    case "personal.leisure":
      return (data.free || []).filter((f) => f.date >= today && f.date <= until).map((f) => ({ recordId: `free-${f.date}-${f.start}`, type: "leisure", payload: { start: isoAt(f.date, f.start, offset(f.date)), end: isoAt(f.date, f.end, offset(f.date)) } }));
    case "personal.entwindows":
      return (hq.ecosystem?.entWindows || []).filter((w) => Number.isInteger(w.weekday) && /^\d{2}:\d{2}$/.test(w.start) && /^\d{2}:\d{2}$/.test(w.end)).map((w) => ({ recordId: `win-${w.weekday}-${w.start}`, type: "entwindow", payload: { weekday: w.weekday, start: w.start, end: w.end } }));
    case "personal.interests":
      return (hq.ecosystem?.interests || []).filter((n) => typeof n === "string" && n.trim()).slice(0, 50).map((n) => ({ recordId: `int-${n.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 60)}`, type: "interest", payload: { name: n.trim().slice(0, 80) } }));
    case "personal.entgoals":
      return (data.goals || []).filter((g) => mine(g) && g.shareEntertainment && !g.private && g.status !== "done").map((g) => ({ recordId: `goal-${g.id}`, type: "entgoal", payload: { title: String(g.title || "Goal").slice(0, 200), target: Math.max(0, Math.round(Number(g.target) || 0)), progress: Math.max(0, Math.round(Number(g.progress) || 0)), unit: String(g.unit || "items").slice(0, 30), period: ["week", "month", "year"].includes(g.period) ? g.period : "year" } }));
    case "personal.socialplans":
      return events.filter((ev) => mine(ev) && ev.shareEntertainment && !ev.private && ev.start >= today && ev.start <= until && ev.status !== "cancelled").map((ev) => ({ recordId: `plan-${ev.id}`, type: "socialplan", payload: { title: String(ev.shareTitle || "Plans").slice(0, 80), date: ev.start, ...(ev.startTime ? { time: ev.startTime } : {}) } }));
    default:
      return [];
  }
}

/** A stable fingerprint of a payload (key order doesn't matter), so unchanged items aren't re-sent. */
export function fingerprint(payload) {
  const canon = (v) => (Array.isArray(v) ? `[${v.map(canon).join(",")}]` : v && typeof v === "object" ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(",")}}` : JSON.stringify(v));
  const s = canon(payload);
  let h1 = 0x811c9dc5, h2 = 0;
  for (let i = 0; i < s.length; i++) { h1 = Math.imul(h1 ^ s.charCodeAt(i), 16777619) >>> 0; h2 = (h2 * 31 + s.charCodeAt(i)) >>> 0; }
  return `${h1.toString(16)}${h2.toString(16)}`;
}

/**
 * The difference between what was last published and what's true now → changes to append.
 * prev: Map(key → { rev, fp }) ; now: [{ recordId, type, payload }] for one category.
 */
export function diffPublished(category, prev, now) {
  const seen = new Set(), out = [];
  for (const it of now) {
    const key = `${category}|${it.recordId}`;
    seen.add(key);
    const fp = fingerprint(it.payload), old = prev.get(key);
    if (old && old.fp === fp && !old.deleted) continue;
    out.push({ key, category, recordId: it.recordId, type: it.type, payload: it.payload, op: !old || old.deleted ? "create" : "update", rev: (old?.rev || 0) + 1, fp });
  }
  for (const [key, old] of prev) {
    if (!key.startsWith(`${category}|`) || seen.has(key) || old.deleted) continue;
    out.push({ key, category, recordId: key.slice(category.length + 1), type: old.type, payload: null, op: "delete", rev: (old.rev || 0) + 1, fp: null });
  }
  return out;
}

/**
 * Apply received events to what's kept locally, idempotently:
 * - an event id seen before has no effect;
 * - an event with a revision not newer than what's kept is stale and ignored (out-of-order delivery is fine);
 * - a delete removes the local copy (a tombstone keeps its revision so an older update can't bring it back).
 * kept: Map(`${source}|${category}|${recordId}` → { rev, deleted, payload, ... }). → { apply: [...], stale, dupes }
 */
export function planImport(events, kept, seenEvents = new Set()) {
  const apply = [], state = new Map(kept);
  let stale = 0, dupes = 0;
  for (const e of events) {
    if (seenEvents.has(e.eventId)) { dupes++; continue; }
    seenEvents.add(e.eventId);
    const key = `${e.source}|${e.category}|${e.recordId}`;
    const cur = state.get(key);
    if (cur && cur.rev >= e.rev) { stale++; continue; }
    const next = e.op === "delete" ? { rev: e.rev, deleted: true, payload: null } : { rev: e.rev, deleted: false, payload: e.payload };
    state.set(key, next);
    apply.push({ key, e, next });
  }
  return { apply, stale, dupes, state };
}

/* ── received records on Ash HQ's calendar (device-local times; read-only) ── */
const localDM = (iso) => { const d = new Date(iso); if (Number.isNaN(+d)) return null; return { date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, min: d.getHours() * 60 + d.getMinutes() }; };
const toMinText = (t) => { const [h, m] = String(t).split(":").map(Number); return h * 60 + m; };
export const APP_COLOR = { "specular-hq": "#9B8CFF", "entertainment-os": "#F2A65A" };
const TYPE_ICO = { deadline: "flag", meeting: "users", commitment: "calendar", production: "camera", availreq: "lock", release: "spark", planned: "play", activity: "play", task: "check" };

/**
 * One received record as a calendar item (or null when it has no date): deadlines and production days all day (or at
 * their time), meetings and requirements at their instants, commitments at date+time, releases and plans all day.
 */
export function bridgedCalItem(r) {
  if (!r || r.deleted || r.hidden || !r.payload) return null;
  const p = r.payload, app = APPS[r.app]?.name || r.app;
  const base = { key: `br-${r.id}`, kind: "linked", title: p.title || "", sub: `${app} · ${CATEGORIES[r.category]?.label || r.category}`, color: APP_COLOR[r.app] || "#8AA0B4", ico: TYPE_ICO[r.type] || "link", rk: "bridged", id: r.id, rec: r, readOnly: true, app: r.app, href: `#/ecosystem?app=${r.app}` };
  switch (r.type) {
    case "meeting": case "availreq": {
      const s = localDM(p.start), e = localDM(p.end);
      if (!s || !e) return null;
      if (p.allDay) return { ...base, date: s.date, end: e.date, s: null, f: null };
      return { ...base, date: s.date, end: e.date, s: s.min, f: e.date === s.date ? Math.max(e.min, s.min + 15) : 24 * 60 };
    }
    case "deadline": return { ...base, date: p.due, end: p.due, s: p.dueTime ? toMinText(p.dueTime) : null, f: p.dueTime ? toMinText(p.dueTime) + 15 : null, due: true };
    case "commitment": return { ...base, date: p.date, end: p.date, s: p.time ? toMinText(p.time) : null, f: p.time ? toMinText(p.time) + (p.durationMin || 60) : null };
    case "production": case "release": return { ...base, date: p.date, end: p.date, s: null, f: null };
    case "planned": return p.date ? { ...base, date: p.date, end: p.date, s: null, f: null } : null;
    case "task": return p.due && p.status === "open" ? { ...base, date: p.due, end: p.due, s: null, f: null, due: true } : null;
    default: return null;
  }
}

const hm = (m) => { m = Math.max(0, Math.round(m || 0)); const h = Math.floor(m / 60), r = m % 60; return h ? `${h} h${r ? ` ${r} min` : ""}` : `${r} min`; };
const KIND_WORD = { watch: "watching", game: "gaming", read: "reading", listen: "listening", other: "entertainment" };
/** A received record in one line: { title, detail, date } (date = when it's about, if any). */
export function bridgedSummary(r) {
  const p = r?.payload || {};
  const money = (minor, cur) => { try { return new Intl.NumberFormat("en-US", { style: "currency", currency: cur || "USD" }).format((minor || 0) / 100); } catch { return `${((minor || 0) / 100).toFixed(2)} ${cur || ""}`; } };
  switch (r?.type) {
    case "workload": return { title: `${hm(p.plannedMinutes)} of work planned`, detail: `Week of ${p.weekStart}${p.capacityMinutes ? ` · capacity ${hm(p.capacityMinutes)}` : ""}${p.openTasks != null ? ` · ${p.openTasks} open tasks` : ""}`, date: p.weekStart };
    case "forecast": return { title: `${hm(p.forecastMinutes)} forecast`, detail: `Week of ${p.weekStart}${p.confidence ? ` · ${p.confidence} confidence` : ""}`, date: p.weekStart };
    case "enttime": return { title: `${hm(p.minutes)} ${KIND_WORD[p.kind] || "of entertainment"}`, detail: p.date, date: p.date };
    case "metric": return { title: `${p.name}: ${p.value}${p.unit && p.unit !== "count" ? ` ${p.unit}` : ""}`, detail: p.period, date: null };
    case "revenue": return { title: `Revenue ${money(p.amountMinor, p.currency)}`, detail: `${p.period} (business, as reported by Specular HQ)`, date: null };
    case "income": return { title: `${p.status === "paid" ? "Paid" : "Expected"}: ${money(p.amountMinor, p.currency)}`, detail: `${p.kind} · ${p.date}`, date: p.date };
    case "genre": return { title: p.name, detail: "Favourite genre", date: null };
    case "interest": return { title: p.name, detail: "Interest", date: null };
    case "entgoal": return { title: p.title, detail: `${p.progress || 0} of ${p.target} ${p.unit} this ${p.period}`, date: null };
    case "activity": return { title: p.title, detail: `${hm(p.minutes)} ${KIND_WORD[p.kind] || ""}${p.completed ? " · finished" : ""}`, date: String(p.start || "").slice(0, 10) };
    case "series": return { title: p.title, detail: `${p.progress || "In progress"}${p.nextDate ? ` · next ${p.nextDate}` : ""}`, date: p.nextDate || null };
    case "completed": return { title: p.title, detail: `Finished ${p.completedAt}${p.rating != null ? ` · rated ${p.rating}/10` : ""}`, date: p.completedAt };
    case "meeting": case "availreq": return { title: p.title, detail: String(p.start || "").slice(0, 10), date: String(p.start || "").slice(0, 10) };
    case "deadline": return { title: p.title, detail: `Due ${p.due}${p.project ? ` · ${p.project}` : ""}`, date: p.due };
    default: return { title: p.title || p.name || CATEGORIES[r?.category]?.label || "Record", detail: p.date || p.due || "", date: p.date || p.due || null };
  }
}
