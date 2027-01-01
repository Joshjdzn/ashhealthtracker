#!/usr/bin/env node
/* Generates the machine-readable Ecosystem Bridge v1 contract from js/hq/ecosystem.js:
     docs/ecosystem/openapi.json            OpenAPI 3.1 for the three peer endpoints
     docs/ecosystem/schemas/*.schema.json   JSON Schema (2020-12) for the envelope, pages, capabilities, payloads
     docs/ecosystem/categories.json         every category: from, to, payload type, label, what it's used for
     docs/ecosystem/fixtures/*.json         example pages every app must accept (and invalid ones it must refuse)
   Run: node scripts/ecosystem-spec.mjs        (writes the files)
        node scripts/ecosystem-spec.mjs --check (exits 1 if the files are out of date; the test suite does this) */
import { writeFile, readFile, mkdir } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { CONTRACT, SCHEMA_VERSION, SUPPORTED_VERSIONS, APPS, CATEGORIES, PEER_CONVENTIONS, SCHEMAS, ENVELOPE, MAX_PAGE, NEVER_SHARED, checkEnvelope } from "../js/hq/ecosystem.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "docs", "ecosystem");
const J = (v) => `${JSON.stringify(v, null, 2)}\n`;

/** Our schema subset → standard JSON Schema 2020-12 (nullable → type list). */
function toJsonSchema(s) {
  if (!s || typeof s !== "object") return s;
  const o = {};
  for (const [k, v] of Object.entries(s)) {
    if (k === "nullable") continue;
    if (k === "properties") o.properties = Object.fromEntries(Object.entries(v).map(([p, ps]) => [p, (s.nullable || []).includes(p) ? { anyOf: [toJsonSchema(ps), { type: "null" }] } : toJsonSchema(ps)]));
    else if (k === "items") o.items = toJsonSchema(v);
    else o[k] = v;
  }
  return o;
}
const schemaFile = (id, title, body) => ({ $schema: "https://json-schema.org/draft/2020-12/schema", $id: `https://ash-hq/ecosystem-bridge/v1/${id}.schema.json`, title, ...toJsonSchema(body) });

const capabilities = {
  type: "object", additionalProperties: true,
  required: ["contract", "app", "versions", "schemaVersion", "offers", "accepts"],
  properties: {
    contract: { type: "string", pattern: "^ecosystem-bridge/\\d+$" }, app: { enum: Object.keys(APPS) }, name: { type: "string", maxLength: 80 },
    versions: { type: "array", items: { type: "integer", minimum: 1 } }, schemaVersion: { type: "integer", minimum: 1 },
    offers: { type: "array", items: { type: "string" }, description: "Categories the CALLER may read now (decided by this app from its owner's choices)" },
    accepts: { type: "array", items: { type: "string" }, description: "Categories this app's owner chose to receive from the caller" },
    endpoints: { type: "object" }, limits: { type: "object" }, serverTime: { type: "string", format: "date-time" },
  },
};
const page = {
  type: "object", additionalProperties: true,
  required: ["contract", "app", "events", "next", "more"],
  properties: {
    contract: { enum: [CONTRACT] }, app: { enum: Object.keys(APPS) }, schemaVersion: { type: "integer" },
    events: { type: "array", maxItems: MAX_PAGE, items: { $ref: "envelope.schema.json" } },
    next: { type: "string", maxLength: 120, description: "Opaque cursor: pass it back as ?since= to continue" },
    more: { type: "boolean", description: "True if another page is ready now" },
    resync: { type: "boolean", description: "The cursor given was older than what's retained: start again with since=0 (a snapshot)" },
    snapshot: { type: "boolean", description: "This page is part of a snapshot of the current state (since=0)" },
    serverTime: { type: "string", format: "date-time" },
  },
};

const openapi = {
  openapi: "3.1.0",
  info: { title: "Ecosystem Bridge v1", version: String(SCHEMA_VERSION), summary: `${CONTRACT}: how Ash HQ, Specular HQ and Entertainment OS exchange selected data`, description: "Every app implements these endpoints as a SOURCE for the categories it offers. Readers pull with a bearer key the source issued them. The source decides what the caller may read, from its own owner's choices; sharing starts off. HTTPS only." },
  servers: [{ url: "https://{app-host}", variables: { "app-host": { default: "your-app.example.com" } } }],
  security: [{ bridgeKey: [] }],
  paths: {
    "/api/ecosystem/v1/capabilities": { get: { summary: "What this app speaks and what the caller may read", responses: { 200: { description: "Capabilities", content: { "application/json": { schema: { $ref: "#/components/schemas/Capabilities" } } } }, 401: { $ref: "#/components/responses/Unauthorized" }, 429: { $ref: "#/components/responses/TooMany" } } } },
    "/api/ecosystem/v1/changes": { get: { summary: "Changes after a cursor (or a snapshot with since=0)", parameters: [{ name: "since", in: "query", schema: { type: "string", default: "0" }, description: "A cursor from a previous page, or 0 for a snapshot of the current state" }, { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: MAX_PAGE, default: MAX_PAGE } }], responses: { 200: { description: "A page of change envelopes", content: { "application/json": { schema: { $ref: "#/components/schemas/ChangesPage" } } } }, 400: { description: "A cursor this app didn't give" }, 401: { $ref: "#/components/responses/Unauthorized" }, 429: { $ref: "#/components/responses/TooMany" } } } },
    "/api/ecosystem/v1/health": { get: { summary: "Reachability and key check", responses: { 200: { description: "OK" }, 401: { $ref: "#/components/responses/Unauthorized" } } } },
  },
  components: {
    securitySchemes: { bridgeKey: { type: "http", scheme: "bearer", description: "A key the SOURCE app issued to the caller (Ash HQ's format: ebk1_<id>_<secret>). Scoped to one calling app, revocable, expiring. Never in a URL." } },
    responses: { Unauthorized: { description: "Missing, unknown, revoked or expired key" }, TooMany: { description: "Rate limited; honour Retry-After", headers: { "Retry-After": { schema: { type: "integer" } } } } },
    schemas: {
      Envelope: toJsonSchema(ENVELOPE), Capabilities: capabilities, ChangesPage: { ...page, properties: { ...page.properties, events: { type: "array", maxItems: MAX_PAGE, items: { $ref: "#/components/schemas/Envelope" } } } },
      ...Object.fromEntries(Object.entries(SCHEMAS).map(([k, v]) => [`Payload_${k}`, toJsonSchema(v)])),
    },
  },
  "x-categories": CATEGORIES, "x-peer-conventions": PEER_CONVENTIONS, "x-never-shared-by-ash-hq": NEVER_SHARED, "x-supported-versions": SUPPORTED_VERSIONS,
};

/* ── fixtures: one valid example per category, a tombstone, and invalid ones with the reason they're refused ── */
const EXAMPLES = {
  deadline: { title: "Campaign cut due", due: "2027-01-14", dueTime: "17:00", tz: "America/New_York", project: "Spring campaign", priority: "high", status: "open", url: "https://specular.example.com/projects/p1" },
  meeting: { title: "Client review", start: "2027-01-06T16:00:00Z", end: "2027-01-06T17:00:00Z", status: "confirmed" },
  workload: { weekStart: "2027-01-04", plannedMinutes: 1980, capacityMinutes: 2400, openTasks: 14 },
  task: { title: "Approve the colour grade", due: "2027-01-08", status: "open", priority: "medium", estimateMin: 45 },
  production: { title: "Studio shoot", date: "2027-01-20", kind: "shoot", note: "Full day on site" },
  forecast: { weekStart: "2027-01-11", forecastMinutes: 2700, confidence: "medium" },
  metric: { name: "Active projects", period: "2026-12", value: 9, unit: "count" },
  revenue: { period: "2026-12", amountMinor: 1850000, currency: "USD" },
  income: { date: "2027-01-31", amountMinor: 500000, currency: "USD", kind: "distribution", status: "expected" },
  alert: { title: "Render farm queue is stalled", severity: "warning", at: "2027-01-05T09:12:00Z" },
  commitment: { title: "Portfolio review", date: "2027-01-09", time: "10:00", durationMin: 60, tz: "America/New_York" },
  availreq: { title: "On set (required)", start: "2027-01-20T13:00:00Z", end: "2027-01-20T23:00:00Z", required: true },
  activity: { kind: "watch", title: "Episode 3", start: "2027-01-04T01:30:00Z", minutes: 52, completed: true },
  enttime: { date: "2027-01-04", minutes: 95, kind: "watch" },
  release: { title: "Season 2", date: "2027-02-14", kind: "season", franchise: "Example Saga" },
  series: { title: "Example Saga", kind: "show", progress: "S1 E6", nextDate: "2027-01-08" },
  planned: { title: "Film night pick", kind: "movie", date: "2027-01-09", minutes: 130 },
  genre: { name: "Science fiction", weight: 0.8 },
  watchlist: { title: "A documentary", kind: "movie", addedAt: "2026-12-20" },
  completed: { title: "A novel", kind: "book", completedAt: "2026-12-30", rating: 8 },
  interest: { name: "Film scoring" },
  entgoal: { title: "Read 24 books", target: 24, progress: 1, unit: "books", period: "year" },
  busy: { start: "2027-01-07T19:00:00Z", end: "2027-01-07T20:30:00Z", allDay: false },
  unavailable: { startDate: "2027-01-22", endDate: "2027-01-22" },
  travelrestrict: { startDate: "2027-01-12", endDate: "2027-01-17", availability: "none" },
  vacation: { startDate: "2027-01-12", endDate: "2027-01-17" },
  schedprefs: { workdays: [1, 2, 3, 4, 5], workStart: "09:00", workEnd: "17:30", tz: "America/New_York" },
  capacity: { weekStart: "2027-01-04", availableMinutes: 1800 },
  leisure: { start: "2027-01-09T00:00:00Z", end: "2027-01-09T03:30:00Z" },
  entwindow: { weekday: 5, start: "19:30", end: "23:00" },
  socialplan: { title: "Movie night", date: "2027-01-15", time: "20:00", durationMin: 180 },
};
const valid = Object.entries(CATEGORIES).map(([category, d], i) => ({ schema: CONTRACT, source: d.from, eventId: `${d.from}.fixture.${String(i + 1).padStart(4, "0")}`, recordId: `${d.type}-1`, type: d.type, category, rev: 1, op: "create", at: "2027-01-05T10:00:00Z", cursor: String(i + 1).padStart(8, "0"), payload: EXAMPLES[d.type] }));
const tombstone = { ...valid[0], eventId: "specular-hq.fixture.9001", rev: 2, op: "delete", cursor: "00009001", payload: null };
const invalid = [
  [{ ...valid[0], source: "entertainment-os" }, "a source can only send its own categories"],
  [{ ...valid[0], payload: { ...valid[0].payload, due: "2027-02-30" } }, "dates must be real calendar dates"],
  [{ ...valid[0], payload: { ...valid[0].payload, internalNote: "x" } }, "no fields beyond the schema"],
  [{ ...valid[0], op: "delete" }, "a delete carries no payload"],
  [{ ...valid[0], rev: 0 }, "revisions start at 1"],
  [{ ...valid[0], at: "2027-01-05 10:00" }, "instants carry a zone"],
  [{ ...valid.find((e) => e.type === "income"), payload: { ...EXAMPLES.income, amountMinor: 5000.5 } }, "money is whole minor units"],
  [{ ...valid[0], category: "business.secrets" }, "unknown categories are refused"],
].map(([event, why]) => ({ event, why, refusedBecause: checkEnvelope(event).why || [] }));

const files = {
  "openapi.json": J(openapi),
  "categories.json": J({ contract: CONTRACT, apps: APPS, categories: CATEGORIES, peerConventions: PEER_CONVENTIONS, neverSharedByAshHq: NEVER_SHARED }),
  "schemas/envelope.schema.json": J(schemaFile("envelope", "Change envelope", ENVELOPE)),
  "schemas/capabilities.schema.json": J(schemaFile("capabilities", "Capabilities", capabilities)),
  "schemas/changes-page.schema.json": J(schemaFile("changes-page", "A page of changes", page)),
  ...Object.fromEntries(Object.entries(SCHEMAS).map(([k, v]) => [`schemas/payloads/${k}.schema.json`, J(schemaFile(`payloads/${k}`, `Payload: ${k}`, v))])),
  "fixtures/valid-page.json": J({ contract: CONTRACT, app: "specular-hq", schemaVersion: SCHEMA_VERSION, events: valid.filter((e) => e.source === "specular-hq"), next: "00000012", more: false }),
  "fixtures/valid-entertainment-page.json": J({ contract: CONTRACT, app: "entertainment-os", schemaVersion: SCHEMA_VERSION, events: valid.filter((e) => e.source === "entertainment-os"), next: "00000022", more: false }),
  "fixtures/valid-ash-hq-page.json": J({ contract: CONTRACT, app: "ash-hq", schemaVersion: SCHEMA_VERSION, events: valid.filter((e) => e.source === "ash-hq"), next: "00000034", more: false }),
  "fixtures/tombstone.json": J(tombstone),
  "fixtures/invalid-events.json": J(invalid),
  "fixtures/resync-page.json": J({ contract: CONTRACT, app: "specular-hq", events: [], next: "0", more: true, resync: true }),
};

const check = process.argv.includes("--check");
let stale = [];
for (const [rel, body] of Object.entries(files)) {
  const p = join(out, rel);
  if (check) { const cur = await readFile(p, "utf8").catch(() => null); if (cur !== body) stale.push(rel); continue; }
  await mkdir(dirname(p), { recursive: true });
  await writeFile(p, body);
}
if (check) { if (stale.length) { console.error(`Out of date: ${stale.join(", ")}. Run node scripts/ecosystem-spec.mjs`); process.exit(1); } console.log(`${Object.keys(files).length} contract files up to date`); }
else console.log(`Wrote ${Object.keys(files).length} files to docs/ecosystem/`);
export { files, valid, invalid };
