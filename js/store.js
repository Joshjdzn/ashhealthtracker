/* ──────────────────────────────────────────────────────────────────────────
   The log lives on the server (Postgres on Railway). Apple Health lands
   there through /api/ingest; this file is the page's side of the API.

   Until the first real day arrives, the page shows four months of sample
   days so every chart has something to draw. They are never saved.
   ────────────────────────────────────────────────────────────────────────── */
import { DEFAULT_GOALS, addDays } from "./metrics.js";
import { nutrientsFor } from "./nutrition.js";

/**
 * While you explore sample data (Settings → General), writes are refused here, before they leave the page. The page
 * has already shown the change, so it stays in this tab until “Back to my data” reloads everything from the server.
 * Ash HQ settings and records don't even get this far (saveHQ and saveRecord keep them in the tab); refusing them
 * here too catches anything that goes around those.
 *
 * Ask Ash is paused too: it answers from your real records (a question would cost tokens and be kept in its record
 * of what was sent), and Google Calendar gets no new events, answers or invitations.
 *
 * Still sent while exploring, on purpose: sign-in and security (password, two-step, passkeys, sessions), upload
 * tokens, backup links and API keys, connecting and syncing accounts, push notifications on this device, and checks
 * that change nothing. views.js EXPLORE_SAVES says the same to you: keep the two in step.
 */
export const sampleGuard = { on: false };
// your records and days, imports, reviews, restores, the achievements ledger
const RECORD_WRITES = /^\/api\/(days|photos|items|import|review|achievements\/ledger|backups\/[^/]+\/restore)(\/|$)/;

/**
 * Sprint 06: a sensitive action answers 403 { reauth: true } unless you signed in or confirmed it's you in the
 * last ten minutes. The page registers a handler (js/hq/authui.js) that asks for your password (and code, or a
 * passkey); the request is then sent once more.
 */
let reauthHandler = null;
export const setReauthHandler = (fn) => { reauthHandler = fn; };
/**
 * Sprint 09: when the session ends while something is unsaved, the page keeps the change and asks you to sign in
 * again (in another tab), instead of leaving for the sign-in page and losing it. The handler answers true when it
 * took care of it; otherwise the page goes to sign-in as before.
 */
let authLostHandler = null;
export const setAuthLostHandler = (fn) => { authLostHandler = fn; };
const signedOut = (write, elsewhere = false) => {
  if (authLostHandler?.({ write, elsewhere })) return Object.assign(new Error("Signed out"), { signedOut: true, elsewhere });
  location.href = "/login";
  return new Error("Signed out");
};
/** Before something that isn't a JSON call (a download link, an upload): make sure this session can do it. */
export async function ensureRecent() {
  const res = await fetch("/api/security/fresh", { credentials: "same-origin" });
  if (res.status === 401) { location.href = "/login"; return false; }
  const d = await res.json().catch(() => ({}));
  if (d.recent) return true;
  return reauthHandler ? reauthHandler(d) : false;
}

/* Sprint 12 (known bug): while exploring samples, settings and actions that touch your real data or an outside service
   stayed live, so a change made while exploring (a dismissed suggestion, a dashboard, a hidden card, an RSVP) reached
   your real settings or calendar. They stay in this tab now, as the sample banner promises. Account and security
   settings (password, sessions, passkeys, backups, connections) aren't sample data and still work. */
const SAMPLE_BLOCKED = /^\/api\/(hq|prefs|goals|grooming|plan|achievement-tiers|notifications\/(settings|dismiss|read|snooze)|automation\/(apply|undo|run)|rules\/decide|calendar\/(create|rsvp|occurrence)|mail\/(send|thread|reclassify|drafts)|shares|bin\/restore|ecosystem\/sync)(\/|$|\?)/;
// also: automation rules applied to older mail, transactions and events, and Ask Ash (a question, clearing its record)
const ALSO_BLOCKED = /^\/api\/(rules\/[^/]+\/backfill|ask(\/log)?)(\?|$)/;
/** Would this request be refused while exploring? (Exported for tests.) */
export const sampleBlocked = (method, path) => method !== "GET" && (RECORD_WRITES.test(path) || SAMPLE_BLOCKED.test(path) || ALSO_BLOCKED.test(path));
// what a refusal says: your Inbox, Google Calendar and Ask Ash in their own words; a record or document wasn't saved
// at all; a setting or an action stays in this tab
const OWN_WORDS = [
  [/^\/api\/mail\//, "You're exploring sample data, so your Inbox isn't changed and nothing is sent. Choose “Back to my data” to work with your mail."],
  [/^\/api\/calendar\//, "You're exploring sample data, so nothing is added to Google Calendar and no one is invited. Choose “Back to my data” to use your calendars."],
  [/^\/api\/ask(\/|\?|$)/, "Ask Ash is paused while you explore sample data: it answers from your real records. Choose “Back to my data” to ask it."],
];
const sampleRefusal = (path) => Object.assign(new Error(OWN_WORDS.find(([re]) => re.test(path))?.[1]
  || (RECORD_WRITES.test(path) || path.startsWith("/api/docs/")
    ? "You're exploring sample data, so nothing was saved. Choose “Back to my data” to work with your own records."
    : "You're exploring sample data, so this change stays in this tab and isn't saved.")), { sample: true });

async function call(method, path, body, retried = false) {
  if (sampleGuard.on && sampleBlocked(method, path)) throw sampleRefusal(path);
  const res = await fetch(path, {
    method,
    credentials: "same-origin",
    headers: body === undefined ? {} : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 401) { const d = await res.json().catch(() => ({})); throw signedOut(method !== "GET", d?.signedOutElsewhere === true); }
  const data = await res.json().catch(() => ({}));
  if (res.status === 403 && data.reauth && reauthHandler && !retried) {
    if (await reauthHandler(data)) return call(method, path, body, true);
    throw Object.assign(new Error("Not confirmed, so nothing changed."), { status: 403, cancelled: true, data });
  }
  if (!res.ok) throw Object.assign(new Error(data.error || `Server said ${res.status}`), { status: res.status, data });
  return data;
}

/** A document's file, sent as raw bytes; the server checks its type, cleans it and encrypts it. */
export async function uploadDocFile(file, { identity = false } = {}) {
  if (sampleGuard.on) throw sampleRefusal("/api/docs/file");
  const res = await fetch(`/api/docs/file?${new URLSearchParams({ name: file.name || "document", ...(identity ? { identity: "1" } : {}) })}`, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/octet-stream", "x-ash-upload": "1" }, body: file });
  if (res.status === 401) { location.href = "/login"; throw new Error("Signed out"); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `Server said ${res.status}`), { status: res.status, data });
  return data.file;
}

/** A documents archive (.zip) back to the server: files are checked, re-encrypted and stored under their ids. */
export async function restoreDocsArchive(buf) {
  if (sampleGuard.on) throw sampleRefusal("/api/docs/archive");
  if (!(await ensureRecent())) throw Object.assign(new Error("Not confirmed, so nothing changed."), { cancelled: true });
  const res = await fetch("/api/docs/archive", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/octet-stream", "x-ash-upload": "1" }, body: buf });
  if (res.status === 401) { location.href = "/login"; throw new Error("Signed out"); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `Server said ${res.status}`), { status: res.status, data });
  return data;
}

/** { days, goals, lastSync, storage, open, library, plan, achievements, lookup } */
export const fetchState = () => call("GET", "/api/state");

export const api = {
  putDay: (key, day) => call("PUT", `/api/days/${key}`, day),
  patchDay: (key, fields) => call("PATCH", `/api/days/${key}`, fields),
  photos: () => call("GET", "/api/photos"),
  addPhoto: (photo) => call("POST", "/api/photos", photo),
  deletePhoto: (id) => call("DELETE", `/api/photos/${encodeURIComponent(id)}`),
  deleteDay: (key) => call("DELETE", `/api/days/${key}`),
  eraseDays: () => call("DELETE", "/api/days"),
  putGoals: (goals) => call("PUT", "/api/goals", goals),
  importAll: (doc) => call("POST", "/api/import", doc),

  settings: () => call("GET", "/api/settings"),
  putPrefs: (prefs) => call("PUT", "/api/prefs", prefs),
  createToken: (name) => call("POST", "/api/tokens", { name }),
  revealToken: (id) => call("GET", `/api/tokens/${id}`),
  renameToken: (id, name) => call("PUT", `/api/tokens/${id}`, { name }),
  rotateToken: (id) => call("POST", `/api/tokens/${id}/rotate`, {}),
  deleteToken: (id) => call("DELETE", `/api/tokens/${id}`),
  createBackupLink: (name) => call("POST", "/api/backup-links", { name }),
  revealBackupLink: (id) => call("GET", `/api/backup-links/${id}`),
  deleteBackupLink: (id) => call("DELETE", `/api/backup-links/${id}`),
  notifications: () => call("GET", "/api/notifications"),
  notifRead: (ids) => call("POST", "/api/notifications/read", { ids }),
  notifDismiss: (ids) => call("POST", "/api/notifications/dismiss", { ids }),
  notifSnooze: (ids, hours = 24) => call("POST", "/api/notifications/snooze", { ids, hours }),
  notifHistory: () => call("GET", "/api/notifications/history"),
  notifCheck: () => call("POST", "/api/notifications/check", {}),
  notifSettings: () => call("GET", "/api/notifications/settings"),
  putNotifSettings: (s) => call("PUT", "/api/notifications/settings", s),
  pushSubscribe: (subscription) => call("POST", "/api/push/subscribe", { subscription }),
  pushUnsubscribe: (endpoint) => call("POST", "/api/push/unsubscribe", { endpoint }),
  pushTest: () => call("POST", "/api/push/test", {}),
  changePassword: (current, next) => call("PUT", "/api/password", { current, next }),
  revokeSessions: () => call("POST", "/api/sessions/revoke", {}),
  review: (body) => call("POST", "/api/review", body),

  putItem: (kind, item) => call("PUT", `/api/items/${kind}/${encodeURIComponent(item.id)}`, item),
  deleteItem: (kind, id) => call("DELETE", `/api/items/${kind}/${encodeURIComponent(id)}`),
  listBin: () => call("GET", "/api/bin"),
  listShares: () => call("GET", "/api/shares"),
  createShare: (body) => call("POST", "/api/shares", body),
  revokeShare: (id) => call("DELETE", `/api/shares/${encodeURIComponent(id)}`),
  restoreBin: (key) => call("POST", "/api/bin/restore", { key }),
  searchFood: (q) => call("GET", `/api/food/search?q=${encodeURIComponent(q)}`),
  estimateFood: (text) => call("POST", "/api/food/estimate", { text }),
  readLiftPhotos: (body) => call("POST", "/api/lifts/read", body),
  putFoodApis: (body) => call("PUT", "/api/food-apis", body),
  testFoodApi: (provider) => call("POST", "/api/food-apis/test", { provider }),
  putPlan: (plan) => call("PUT", "/api/plan", plan),
  putGrooming: (routine) => call("PUT", "/api/grooming", routine),
  putHQ: (hq) => call("PUT", "/api/hq", hq),
  // connections and Ash Inbox (synced mail is fetched a page at a time, never kept in /api/state)
  connections: () => call("GET", "/api/connections"),
  addSynthetic: (preset, name) => call("POST", "/api/connections/synthetic", { preset, name }),
  addSimplefin: (body) => call("POST", "/api/connections/simplefin", body),
  // automation rules: test (changes nothing), apply to older items (confirmed), history
  ask: (messages, from) => call("POST", "/api/ask", { messages, ...(from ? { from } : {}) }),
  askUsage: () => call("GET", "/api/ask/usage"),
  weather: (lat, lng) => call("GET", `/api/weather?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}`),
  placeSearch: (q) => call("GET", `/api/weather/search?q=${encodeURIComponent(q)}`),
  radarFeeds: () => call("GET", "/api/radar/feeds"),
  systemCheck: () => call("GET", "/api/system/check"),
  radarCheck: (url) => call("POST", "/api/radar/check", { url }),
  security: () => call("GET", "/api/security"),
  // Sprint 09: background automation on the server
  automation: () => call("GET", "/api/automation"),
  automationHistory: (job, cursor) => call("GET", `/api/automation/history?${new URLSearchParams({ ...(job ? { job } : {}), ...(cursor ? { cursor } : {}) })}`),
  automationRun: (job, dry = false) => call("POST", "/api/automation/run", { job, dry }),
  automationProposals: () => call("GET", "/api/automation/proposals"),
  automationApply: (det, key, pick, ops = null, revs = null) => call("POST", "/api/automation/apply", { det, key, pick, ...(ops ? { ops } : {}), ...(revs ? { revs } : {}) }),
  automationUndo: (id) => call("POST", "/api/automation/undo", { id }),
  // Sprint 10: Ecosystem Bridge (Specular HQ, Entertainment OS)
  ecosystem: () => call("GET", "/api/ecosystem"),
  ecoPeer: (app, body) => call("PUT", `/api/ecosystem/peers/${app}`, body),
  ecoKeyIn: (app, key) => call("POST", `/api/ecosystem/peers/${app}/key`, { key }),
  ecoCheck: (app) => call("POST", `/api/ecosystem/peers/${app}/check`, {}),
  ecoPreview: (app) => call("GET", `/api/ecosystem/peers/${app}/preview`),
  ecoVerify: (app) => call("POST", `/api/ecosystem/peers/${app}/verify`, {}),
  companionList: () => call("GET", "/api/companion/devices"),
  companionCreate: (name, scopes) => call("POST", "/api/companion/devices", { name, scopes }),
  companionRevoke: (id) => call("DELETE", `/api/companion/devices/${id}`),
  ecoDisconnect: (app, deleteData) => call("DELETE", `/api/ecosystem/peers/${app}`, { deleteData }),
  ecoIssue: (app, rotate = null) => call("POST", "/api/ecosystem/keys", { app, ...(rotate ? { rotate } : {}) }),
  ecoRevoke: (id) => call("DELETE", `/api/ecosystem/keys/${id}`),
  ecoSync: () => call("POST", "/api/ecosystem/sync", {}),
  // Sprint 12: Specular's provisional contract, resetting a sync
  ecoSigning: (app) => call("POST", `/api/ecosystem/peers/${app}/signing`, {}),
  ecoSigningRevoke: (app) => call("DELETE", `/api/ecosystem/peers/${app}/signing`),
  ecoPushPreview: (app) => call("GET", `/api/ecosystem/peers/${app}/push-preview`),
  ecoReset: (app) => call("POST", `/api/ecosystem/peers/${app}/reset`, {}),
  // Sprint 06: sign-in security
  secSessions: () => call("GET", "/api/security/sessions"),
  secEndSession: (id, wipe = false) => call("DELETE", `/api/security/sessions/${encodeURIComponent(id)}${wipe ? "?wipe=1" : ""}`),
  secEndOthers: () => call("POST", "/api/security/sessions/others", {}),
  secPolicy: (p) => call("PUT", "/api/security/policy", p),
  secReauth: (password, code) => call("POST", "/api/security/reauth", { password, code }, true),
  secMfaStart: () => call("POST", "/api/security/2fa/start", {}),
  secMfaConfirm: (code) => call("POST", "/api/security/2fa/confirm", { code }),
  secMfaDisable: (password, code) => call("POST", "/api/security/2fa/disable", { password, code }),
  secRecovery: () => call("POST", "/api/security/recovery", {}),
  secPasskeyOptions: () => call("POST", "/api/security/passkeys/options", {}),
  secPasskeyVerify: (response, name) => call("POST", "/api/security/passkeys/verify", { response, name }),
  secPasskeyRename: (id, name) => call("PUT", `/api/security/passkeys/${encodeURIComponent(id)}`, { name }),
  secPasskeyRemove: (id) => call("DELETE", `/api/security/passkeys/${encodeURIComponent(id)}`),
  secEvents: (cursor, kind) => call("GET", `/api/security/events?${new URLSearchParams({ ...(cursor ? { cursor } : {}), ...(kind ? { kind } : {}) })}`),
  secLegacyClose: () => call("POST", "/api/security/legacy/close", {}),
  secSetup: (patch) => call("PUT", "/api/security/setup", patch),
  verifyBackup: (id) => call("GET", `/api/backups/${encodeURIComponent(id)}/verify`),
  recordsStatus: () => call("GET", "/api/security/records"),
  recordsEncrypt: () => call("POST", "/api/security/records/encrypt", { confirm: "encrypt" }),
  recordsDecrypt: () => call("POST", "/api/security/records/decrypt", { confirm: "decrypt" }),
  sealOlderBackups: () => call("POST", "/api/security/backups/seal-older", {}),
  securityRekey: () => call("POST", "/api/security/rekey", {}),
  securityReset: () => call("POST", "/api/security/reset-key", { confirm: "start-fresh" }),
  restoreDocs: (buf) => restoreDocsArchive(buf),
  activation: () => call("GET", "/api/activate"),
  askLog: (cursor) => call("GET", `/api/ask/log${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`),
  askLogClear: () => call("DELETE", "/api/ask/log"),
  search: (q, scope = "all", cursor) => call("GET", `/api/search?${new URLSearchParams({ q, scope, ...(cursor ? { cursor } : {}) })}`),
  deleteDocFile: (id) => call("DELETE", `/api/docs/file/${encodeURIComponent(id)}`),
  testRule: (rule, days) => call("POST", "/api/rules/test", { rule, days }),
  decideRule: (id, verdict) => call("POST", "/api/rules/decide", { id, verdict }), // Sprint 11 §22: approve or skip a run waiting for your OK
  backfillRule: (id, days) => call("POST", `/api/rules/${encodeURIComponent(id)}/backfill`, { days, confirm: true }),
  ruleLog: (id) => call("GET", `/api/rules/log${id ? `?rule=${encodeURIComponent(id)}` : ""}`),
  putConnection: (id, body) => call("PUT", `/api/connections/${id}`, body),
  syncConnection: (id, service) => call("POST", `/api/connections/${id}/sync`, service ? { service } : {}),
  deleteConnection: (id, removeData = false) => call("DELETE", `/api/connections/${id}${removeData ? "?data=remove" : ""}`),
  mailThreads: (params) => call("GET", `/api/mail/threads?${new URLSearchParams(Object.entries(params).filter(([, v]) => v != null && v !== "" && v !== false))}`),
  mailSummary: () => call("GET", "/api/mail/summary"),
  mailThread: (id) => call("GET", `/api/mail/thread/${encodeURIComponent(id)}`),
  mailCats: (id, add, rm) => call("POST", `/api/mail/thread/${encodeURIComponent(id)}/cats`, { add, rm }),
  mailHandled: (id, done) => call("POST", `/api/mail/thread/${encodeURIComponent(id)}/handled`, { done }),
  mailDo: (id, action, confirm = false) => call("POST", `/api/mail/thread/${encodeURIComponent(id)}/do`, { action, confirm }),
  mailDrafts: () => call("GET", "/api/mail/drafts"),
  putDraft: (d) => call("PUT", `/api/mail/drafts/${encodeURIComponent(d.id)}`, d),
  deleteDraft: (id) => call("DELETE", `/api/mail/drafts/${encodeURIComponent(id)}`),
  sendMail: (draft, resend = false) => call("POST", "/api/mail/send", { draft, confirm: true, ...(resend ? { resend: true } : {}) }),
  checkSent: (draft) => call("POST", "/api/mail/send/check", { draft }),
  resolveSend: (draft, sent) => call("POST", "/api/mail/send/resolve", { draft, sent }),
  testMailRule: (rule) => call("POST", "/api/mail/rules/test", { rule }),
  reclassifyMail: () => call("POST", "/api/mail/reclassify", {}),
  // connected Google calendars: changes go to Google first and are kept here once Google has them
  gcals: () => call("GET", "/api/calendar/calendars"),
  gcalCreate: (body) => call("POST", "/api/calendar/create", body),
  gcalRsvp: (id, response) => call("POST", "/api/calendar/rsvp", { id, response }),
  gcalOccurrence: (body) => call("POST", "/api/calendar/occurrence", body),
  gcalFreeBusy: (emails, from, to) => call("POST", "/api/calendar/freebusy", { emails, from, to }),
  putGoogleEvent: (rec, notify) => call("PUT", `/api/items/event/${encodeURIComponent(rec.id)}${notify ? "?notify=all" : ""}`, rec),
  deleteGoogleEvent: (id, notify) => call("DELETE", `/api/items/event/${encodeURIComponent(id)}${notify ? "?notify=all" : ""}`),
  calFeeds: () => call("GET", "/api/calfeeds"),
  addCalFeed: (body) => call("POST", "/api/calfeeds", body),
  refreshCalFeed: (id) => call("POST", id ? `/api/calfeeds/${encodeURIComponent(id)}/refresh` : "/api/calfeeds/refresh", {}),
  putCalFeed: (id, body) => call("PUT", `/api/calfeeds/${encodeURIComponent(id)}`, body),
  deleteCalFeed: (id) => call("DELETE", `/api/calfeeds/${encodeURIComponent(id)}`),
  putTiers: (tiers) => call("PUT", "/api/achievement-tiers", tiers),
  ledger: (body) => call("POST", "/api/achievements/ledger", body),

  backups: () => call("GET", "/api/backups"),
  backupNow: () => call("POST", "/api/backups", {}),
  setBackupEvery: (everyHours) => call("PUT", "/api/backups/settings", { everyHours }),
  restoreBackup: (id, body = {}) => call("POST", `/api/backups/${encodeURIComponent(id)}/restore`, body),
  previewRestore: (id, mode) => call("POST", `/api/backups/${encodeURIComponent(id)}/preview`, { mode }),
  setBackupBudget: (budgetMB) => call("PUT", "/api/backups/settings", { budgetMB }),
  protect: () => call("GET", "/api/protect"),
  protectVerify: () => call("POST", "/api/protect/verify-latest", {}),
  protectIntegrity: () => call("POST", "/api/protect/integrity", {}),
  protectRehearse: () => call("POST", "/api/protect/rehearse", {}),
  kitSaved: () => call("POST", "/api/protect/recovery-kit/saved", {}),
  rotateRecoveryKey: () => call("POST", "/api/protect/recovery-key/rotate", {}),
};

/** Check a file before sending it: it must look like an export. */
export function readExport(text) {
  const s = JSON.parse(text);
  if (!s || typeof s !== "object" || typeof s.days !== "object" || Array.isArray(s.days)) throw new Error("Not an Ash Health export");
  const out = { days: s.days };
  // a department export carries no Health targets: leave yours alone rather than resetting them
  if (s.goals && typeof s.goals === "object") out.goals = { ...DEFAULT_GOALS, ...s.goals };
  else if (s.partial !== true) out.goals = { ...DEFAULT_GOALS };
  // Newer exports and backups also carry your library, training plan, grooming routine, Ash HQ, achievement settings and defaults.
  if (s.library && typeof s.library === "object") out.library = s.library;
  if (s.hq && typeof s.hq === "object") out.hq = s.hq;
  if (s.plan !== undefined) out.plan = s.plan;
  if (s.grooming !== undefined) out.grooming = s.grooming;
  if (s.partial === true) { out.partial = true; out.departments = Array.isArray(s.departments) ? s.departments.map(String).slice(0, 10) : []; }
  if (s.achievements && typeof s.achievements === "object") out.achievements = s.achievements;
  if (s.prefs && typeof s.prefs === "object") out.prefs = s.prefs;
  return out;
}


/* ── sample data ───────────────────────────────────────────────────────── */

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clock = (mins) => {
  const m = ((Math.round(mins) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

/** The sample week: three lifting days, two cardio days, two rest days. */
export const DEMO_PLAN = { days: { mon: "strength", tue: "cardio", wed: "rest", thu: "strength", fri: "cardio", sat: "strength", sun: "rest" }, since: null };

const CARDIO = [
  // [type, weight, [earliest start hour, latest], [min, max] minutes, kcal per minute]
  ["Running", 3, [6, 8], [25, 45], 11],
  ["Cycling", 2, [7, 18], [35, 60], 9],
  ["High Intensity Interval Training", 1, [6, 18], [20, 30], 12],
  ["Walking", 1, [12, 19], [40, 60], 4.5],
];

const usda = (ref, provider = "USDA SR Legacy") => ({ kind: "database", provider, ref: String(ref), url: `https://fdc.nal.usda.gov/food-details/${ref}/nutrients` });
const g100 = { label: "100 g", amount: 100, unit: "g", grams: 100 };
const nut = (kcal, protein, carbs, fat, fiber) => ({ kcal, protein, carbs, fat, fiber });

/** Foods the sample diary is built from: per one serving, with honest sources. */
const DEMO_FOODS = [
  { id: "demo_yogurt", name: "Zero Sugar Vanilla Yogurt", brand: "Chobani", serving: { label: "1 container (150 g)", amount: 1, unit: "serving", grams: 150 }, nutrients: nut(60, 11, 5, 0, 0),
    source: { kind: "verified", provider: "USDA Branded Foods", ref: "2034567", note: "Label data from Chobani, LLC." }, lookupKey: "usda:2034567" },
  { id: "demo_oats", name: "Oats, rolled, dry", serving: { label: "½ cup (40 g)", amount: 0.5, unit: "cup", grams: 40 }, nutrients: nut(150, 5, 27, 3, 4), source: usda(173904) },
  { id: "demo_banana", name: "Bananas, raw", serving: { label: "1 medium (118 g)", amount: 1, unit: "piece", grams: 118 }, nutrients: nut(105, 1.3, 27, 0.4, 3.1), source: usda(173944) },
  { id: "demo_egg", name: "Egg, whole, cooked", serving: { label: "1 large (50 g)", amount: 1, unit: "piece", grams: 50 }, nutrients: nut(78, 6.3, 0.6, 5.3, 0), source: usda(173424) },
  { id: "demo_toast", name: "Bread, whole-wheat, toasted", serving: { label: "1 slice (29 g)", amount: 1, unit: "piece", grams: 29 }, nutrients: nut(88, 4.4, 14.9, 1.2, 2), source: usda(172688) },
  { id: "demo_shake", name: "Specular Protein Shake", serving: { label: "1 shake", amount: 1, unit: "serving" }, nutrients: nut(210, 35, 12, 4, 2), source: { kind: "custom" }, favorite: true },
  { id: "demo_chicken", name: "Chicken breast, roasted", serving: g100, nutrients: nut(165, 31, 0, 3.6, 0), source: usda(171477) },
  { id: "demo_rice", name: "Rice, white, cooked", serving: g100, nutrients: nut(130, 2.7, 28.2, 0.3, 0.4), portions: [{ label: "1 cup (158 g)", unit: "cup", amount: 1, grams: 158 }], source: usda(169757) },
  { id: "demo_broccoli", name: "Broccoli, cooked", serving: g100, nutrients: nut(35, 2.4, 7.2, 0.4, 3.3), portions: [{ label: "1 cup (156 g)", unit: "cup", amount: 1, grams: 156 }], source: usda(169967) },
  { id: "demo_salmon", name: "Salmon, Atlantic, farmed, cooked", serving: g100, nutrients: nut(206, 22.1, 0, 12.4, 0), source: usda(175168) },
  { id: "demo_potato", name: "Sweet potato, baked", serving: g100, nutrients: nut(90, 2, 20.7, 0.2, 3.3), source: usda(168483) },
  { id: "demo_pasta", name: "Pasta, cooked", serving: g100, nutrients: nut(158, 5.8, 30.9, 0.9, 1.8), portions: [{ label: "1 cup (140 g)", unit: "cup", amount: 1, grams: 140 }], source: usda(169736) },
  { id: "demo_almonds", name: "Almonds", serving: { label: "1 oz (28 g)", amount: 1, unit: "oz", grams: 28 }, nutrients: nut(164, 6, 6.1, 14.2, 3.5), source: usda(170567) },
  { id: "demo_hoagie", name: "Turkey hoagie (classic)", brand: "Wawa", serving: { label: "1 classic hoagie", amount: 1, unit: "serving", grams: 300 }, nutrients: nut(680, 38, 72, 26, null),
    source: { kind: "estimate", provider: "Claude", confidence: "medium", note: "Typical deli turkey hoagie on a 10-inch roll with cheese and mayo; Wawa's own numbers may differ." } },
];
const FOOD = Object.fromEntries(DEMO_FOODS.map((f) => [f.id, f]));

const DEMO_MEALS = [
  { id: "demo_meal_breakfast", name: "Usual breakfast", favorite: true, items: [["demo_yogurt", 1, "serving"], ["demo_oats", 1, "serving"], ["demo_banana", 1, "piece"]] },
  { id: "demo_meal_bowl", name: "Chicken rice bowl", items: [["demo_chicken", 170, "g"], ["demo_rice", 1, "cup"], ["demo_broccoli", 1, "cup"]] },
];

/** One diary entry for qty × unit of a demo food, frozen the way the page saves them. */
function entry(id, qty, unit, meal, time, n) {
  const f = FOOD[id];
  const v = nutrientsFor(f, qty, unit);
  const e = { id: `demo_e${n}`, meal, name: f.name, qty, unit, serving: f.serving, ...v, source: f.source, foodId: f.id };
  if (f.brand) e.brand = f.brand;
  if (time) e.time = time;
  return e;
}

/** Sets that climb slowly over the weeks, the way a real log does. */
const PROGRAMS = [
  [["Bench press", 3, 8, 135, 155], ["Overhead press", 3, 8, 85, 95], ["Incline dumbbell press", 3, 10, 45, 55], ["Triceps pushdown", 3, 12, 50, 60]],
  [["Back squat", 3, 6, 185, 215], ["Romanian deadlift", 3, 8, 155, 185], ["Leg press", 3, 10, 270, 320], ["Calf raise", 3, 12, 180, 200]],
  [["Deadlift", 3, 5, 225, 265], ["Barbell row", 3, 8, 135, 155], ["Lat pulldown", 3, 10, 120, 140], ["Biceps curl", 3, 12, 30, 35]],
];
function lifts(program, t, r, n) {
  return PROGRAMS[program].map(([exercise, sets, reps, from, to], i) => {
    const w = Math.round((from + (to - from) * t) / 5) * 5;
    return {
      id: `demo_l${n}_${i}`, exercise,
      sets: Array.from({ length: sets }, (_, j) => ({ reps: j === sets - 1 && r() < 0.35 ? reps - 1 : reps, weight: w, unit: "lb" })),
    };
  });
}

/**
 * 120 believable days ending today, stored the way the server stores them:
 * food, sleep, lifts and creatine by hand; steps, fitness, workouts and
 * weight from Apple Health. The last three weeks are itemised in the food
 * diary; earlier days hold quick-add totals, like a log from before the
 * diary. Some days are left unlogged or half-logged on purpose, so the
 * "no data" and "partial" states have something to show.
 */
export function seed(today) {
  const r = rng(20260927);
  const n = (mu, sd) => mu + sd * (r() + r() + r() - 1.5) * 1.15;
  const N = 120;
  const days = {};
  const uses = {};
  let eid = 0;
  const pick = (list) => {
    let x = r() * list.reduce((s, w) => s + w[1], 0);
    for (const w of list) { if ((x -= w[1]) <= 0) return w; }
    return list[0];
  };
  const PLAN_BY_DOW = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"].map((d) => DEMO_PLAN.days[d]);
  let strengthCount = 0;
  for (let i = N - 1; i >= 0; i--) {
    const key = addDays(today, -i);
    const t = (N - 1 - i) / (N - 1);
    const dow = new Date(key + "T12:00").getDay();
    const weekend = dow === 0 || dow === 6;
    const manual = {}, apple = {};

    if (r() > 0.06 || i === 0) {
      const trend = 172.3 - 9.6 * (1 - Math.pow(1 - t, 1.35));
      apple.weight = +(i === N - 1 ? 172.3 : trend + n(0, 0.55) + (dow === 1 ? 0.35 : 0)).toFixed(1);
    }

    const food = r();
    const target = Math.round(n(weekend ? 2090 : 1985, 70) / 5) * 5;
    if (food > 0.05 && i > 20) {
      // Before the diary: totals typed in one go.
      manual.protein = Math.round(n(weekend ? 142 : 156, 10));
      manual.fat = Math.round(n(weekend ? 74 : 63, 7));
      manual.carbs = Math.max(90, Math.round((target - manual.protein * 4 - manual.fat * 9) / 4));
      manual.kcal = manual.protein * 4 + manual.carbs * 4 + manual.fat * 9;
      manual.fiber = Math.round(n(31, 5));
      manual.foodDone = food > 0.13; // a few days logged only partway
      if (!manual.foodDone) {
        manual.kcal = Math.round(manual.kcal * 0.55);
        manual.protein = Math.round(manual.protein * 0.5);
        delete manual.carbs; delete manual.fat;
      }
    } else if (food > 0.05 && i > 0) {
      // The diary: breakfast, lunch, a shake, and a dinner sized to land near the day's target.
      const es = [];
      const add = (id, qty, unit, meal, time) => { es.push(entry(id, qty, unit, meal, time, (eid += 1))); uses[id] = { count: (uses[id]?.count || 0) + 1, lastUsedAt: `${key}T12:00:00.000Z` }; };
      if (r() < 0.6) { add("demo_yogurt", 1, "serving", "breakfast", "07:40"); add("demo_oats", 1, "serving", "breakfast", "07:40"); add("demo_banana", 1, "piece", "breakfast", "07:40"); }
      else { add("demo_egg", 3, "piece", "breakfast", "08:10"); add("demo_toast", 2, "piece", "breakfast", "08:10"); }
      const lunch = r();
      if (lunch < 0.14) add("demo_hoagie", 1, "serving", "lunch", "12:30");
      else if (lunch < 0.5) { add("demo_chicken", 150, "g", "lunch", "12:45"); add("demo_pasta", 1, "cup", "lunch", "12:45"); }
      else { add("demo_chicken", 170, "g", "lunch", "12:40"); add("demo_rice", 1, "cup", "lunch", "12:40"); add("demo_broccoli", 1, "cup", "lunch", "12:40"); }
      add("demo_shake", 1, "serving", "snacks", "16:00");
      if (r() < 0.35) add("demo_almonds", 1, "oz", "snacks", "15:10");
      const partial = food <= 0.13;
      if (!partial) {
        const sum = (f) => es.reduce((s, e) => s + (e[f] || 0), 0);
        const left = target - sum("kcal");
        if (r() < 0.5) {
          const potato = 180;
          add("demo_potato", potato, "g", "dinner", "19:00");
          add("demo_broccoli", 1, "cup", "dinner", "19:00");
          add("demo_salmon", Math.max(110, Math.min(260, Math.round((left - 162 - 55) / 2.06 / 5) * 5)), "g", "dinner", "19:00");
        } else {
          add("demo_broccoli", 1, "cup", "dinner", "19:15");
          add("demo_rice", 150, "g", "dinner", "19:15");
          add("demo_chicken", Math.max(120, Math.min(280, Math.round((left - 55 - 195) / 1.65 / 5) * 5)), "g", "dinner", "19:15");
        }
        if (sum("protein") < 150 && i <= 12) add("demo_yogurt", 1, "serving", "snacks", "21:00");
      }
      manual.foods = es;
      manual.foodDone = !partial;
    }
    apple.steps = Math.round(n(weekend ? 8200 : 10600, 1700) / 10) * 10;
    if (r() > 0.1) {
      const bed = 23 * 60 + n(weekend ? 45 : 5, 32);
      manual.bed = clock(bed);
      manual.wake = clock(bed + n(weekend ? 470 : 445, 28));
    }
    // Workouts follow the plan: lifting days, cardio days, rest days (an occasional walk).
    const planned = PLAN_BY_DOW[dow];
    const workouts = [];
    const addWorkout = ([type, , hours, mins, rate]) => {
      const start = Math.round((hours[0] + r() * (hours[1] - hours[0])) * 60 / 5) * 5;
      const dur = Math.round(mins[0] + r() * (mins[1] - mins[0]));
      workouts.push({
        type, start: `${key}T${clock(start)}`, end: `${key}T${clock(start + dur)}`, durationMin: dur,
        kcal: Math.round(dur * rate * (0.85 + r() * 0.3)), avgHR: Math.round(n(type === "Walking" ? 104 : 132, 8)),
      });
    };
    if (planned === "strength" && r() < 0.93) {
      addWorkout(["Traditional Strength Training", 1, [6, 18], [45, 70], 6.5]);
      if (i <= 70) manual.lifts = lifts(strengthCount % 3, t, r, i);
      strengthCount += 1;
    } else if (planned === "cardio" && r() < 0.88) addWorkout(pick(CARDIO));
    else if (planned === "rest" && r() < 0.12) addWorkout(CARDIO[3]);
    apple.workouts = workouts;
    const workoutMins = workouts.reduce((s, w) => s + w.durationMin, 0);
    apple.exerciseMin = Math.round(Math.max(8, workoutMins * 0.95 + n(14, 8)));
    apple.activeKcal = Math.round(n(330, 60) + workouts.reduce((s, w) => s + w.kcal, 0));
    if (i !== 29 && r() > 0.04) manual.creatine = r() < 0.97;
    days[key] = { manual, apple };
  }

  // Today reads like the example: breakfast, lunch and a shake in; dinner, protein and fiber still to go.
  let ti = 0;
  const todayEntries = [
    entry("demo_yogurt", 1, "serving", "breakfast", "07:40", `t${(ti += 1)}`),
    entry("demo_oats", 1, "serving", "breakfast", "07:40", `t${(ti += 1)}`),
    entry("demo_banana", 1, "piece", "breakfast", "07:40", `t${(ti += 1)}`),
    entry("demo_hoagie", 1, "serving", "lunch", "12:30", `t${(ti += 1)}`),
    entry("demo_shake", 1, "serving", "snacks", "16:00", `t${(ti += 1)}`),
  ];
  for (const e of todayEntries) uses[e.foodId] = { count: (uses[e.foodId]?.count || 0) + 1, lastUsedAt: `${today}T12:00:00.000Z` };
  days[today].manual = { foods: todayEntries, foodDone: false, bed: "22:58", wake: "07:00", creatine: true };
  days[today].apple = {
    ...days[today].apple, steps: 11240, activeKcal: 482, exerciseMin: 47,
    workouts: [{ type: "Running", start: `${today}T07:05`, end: `${today}T07:52`, durationMin: 47, kcal: 318, avgHR: 138 }],
  };
  // The last twelve days of protein all land, so the streak card has a story.
  for (let i = 1; i <= 12; i++) {
    const m = days[addDays(today, -i)].manual;
    if (!m.foods && m.protein != null && m.protein < 150) {
      const add = 150 + Math.round(r() * 12) - m.protein;
      m.protein += add;
      m.foodDone = true;
      if (m.carbs != null) m.carbs = Math.max(90, m.carbs - add);
      if (m.fat != null && m.carbs != null) m.kcal = m.protein * 4 + m.carbs * 4 + m.fat * 9;
    }
  }
  const stamp = `${addDays(today, -120)}T12:00:00.000Z`;
  const library = {
    foods: DEMO_FOODS.map((f) => ({ portions: [], ...f, uses: uses[f.id] || { count: 0, lastUsedAt: null }, favorite: !!f.favorite, archived: false, createdAt: stamp, updatedAt: stamp })),
    meals: DEMO_MEALS.map((m) => ({
      id: m.id, name: m.name, favorite: !!m.favorite, archived: false, createdAt: stamp, updatedAt: stamp,
      items: m.items.map(([id, qty, unit], j) => { const e = entry(id, qty, unit, "snacks", null, `${m.id}_${j}`); delete e.meal; return e; }),
    })),
    rewards: [],
  };
  return { demo: true, goals: { ...DEFAULT_GOALS }, days, plan: DEMO_PLAN, library };
}
