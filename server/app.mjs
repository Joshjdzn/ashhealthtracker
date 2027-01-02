/* ──────────────────────────────────────────────────────────────────────────
   The web server: the dashboard's static files behind a login, a small JSON
   API for the page, and /api/ingest for Apple Health.

     GET  /healthz                    public   liveness + database check
     GET  /healthz/version            public   the short commit serving (release confirmation)
     GET  /login  POST /login         public   the password page
     POST /logout
     POST /api/ingest                 token    Apple Health → merged into days
     GET  /api/backup.json            link     today's full backup; ?sheet=1 adds readable tables (Google Sheet)
     POST /api/restore                password the Google Sheet's Restore: { password, backup, link } — replaces the log
     GET  /api/state                  session  everything the page draws
     PUT  /api/days/:key              session  save what you logged (the day's manual bucket);
                                               food, lifts, workouts, measurements, body fat, check-in and
                                               grooming and hydration are kept unless sent
     PATCH /api/days/:key             session  change some of what you logged ({ foods }, { foodDone }, { lifts }, { workouts }, { groom }…)
     DELETE /api/days/:key            session  clear what you logged; Apple's data stays
     DELETE /api/days                 session  erase every day
     PUT  /api/goals                  session
     POST /api/import                 session  replace all days (+ goals)
     GET  /api/review                 session  pre-provenance food/sleep awaiting a decision
     POST /api/review                 session  { keep: [keys], reject: [keys] }

   Food, training and achievements:
     GET  /api/library                session  saved foods, meals, rewards
     GET  /api/photos                 session  progress photos: dates, poses, sizes (no images)
     POST /api/photos                 session  { date, pose, data: base64 JPEG } — metadata stripped
     GET  /api/photos/:id             session  the image (never cached, never public)
     DELETE /api/photos/:id           session  delete one
     PUT  /api/items/:kind/:id        session  save a food, meal, reward, recipe, grooming product or book —
                                               or any Ash HQ record (task, event, journal, txn…; js/hq/records.js)
     PUT  /api/hq                     session  Ash HQ settings (departments, widgets, categories, budgets, privacy)
     DELETE /api/items/:kind/:id      session  (events from a calendar subscription are read-only: 409)
     GET  /api/calfeeds               session  calendar subscriptions (name, host, status — never the address)
     POST /api/calfeeds               session  { name, url } subscribe (checked and read once before it's kept)
     POST /api/calfeeds/:id/refresh   session  read it again now  ·  POST /api/calfeeds/refresh: all of them
     PUT  /api/calfeeds/:id           session  { name, enabled }  ·  DELETE /api/calfeeds/:id: disconnect, events removed
     GET  /api/food/search?q=         session  saved + USDA / FatSecret / Open Food Facts (cached)
     POST /api/food/estimate          session  { text } → an AI estimate, labelled as one
     POST /api/lifts/read             session  { photos: [base64…], today, known, unit } → the sets read from a workout log photo (nothing saved)
     PUT  /api/plan                   session  weekly training plan
     PUT  /api/grooming               session  skincare & grooming routine (js/grooming.js)
     PUT  /api/achievement-tiers      session  your own tier thresholds
     POST /api/achievements/ledger    session  { init: [ids] } first run · { ack: [ids] } celebrated

   Backups (see backup.mjs):
     GET  /api/backups                session  status, schedule, every backup
     POST /api/backups                session  back up now
     PUT  /api/backups/settings       session  { everyHours?, budgetMB? }
     POST /api/backups/:id/preview    session  what a restore would do (counts only) { mode }
     POST /api/backups/:id/restore    session  { mode: "keep-newer"|"replace", confirm: "RESTORE"|"REPLACE" } after backing up the present
     GET  /api/backups/:id/download   session  as an export file

   Data protection (see protect.mjs and docs/BACKUP_AND_RECOVERY.md):
     GET  /api/protect                session  runs, failures, off-site, rehearsal, integrity, recovery key (no contents)
     POST /api/protect/verify-latest  session  checksum, fingerprints and a test restore of the newest backup
     POST /api/protect/integrity      session  full integrity check
     POST /api/protect/rehearse       session  isolated recovery rehearsal
     GET  /api/protect/recovery-kit   session  recent sign-in; the recovery kit text (download)
     POST /api/protect/recovery-kit/saved  session  you've stored it
     POST /api/protect/recovery-key/rotate session  recent sign-in; new key for future off-site copies
     GET  /api/offsite.ashx           link     the encrypted full archive (weekly, by the sheet script)
     POST /api/offsite/ack            link     { sha256, bytes, where } the copy arrived intact
     POST /api/backup-links           session  new backup link { name } (read-only: downloads backups, nothing else)
     GET  /api/backup-links/:id       session  reveal one
     DELETE /api/backup-links/:id     session

   Settings — everything that used to mean editing Railway variables:
     GET  /api/settings               session  tokens (masked), password source, prefs
     PUT  /api/prefs                  session  dashboard defaults
     POST /api/tokens                 session  new upload token { name }
     GET  /api/tokens/:id             session  reveal one token
     PUT  /api/tokens/:id             session  rename { name }
     POST /api/tokens/:id/rotate      session  new value, same name
     DELETE /api/tokens/:id           session
     PUT  /api/password               session  { current, next }
     POST /api/sessions/revoke        session  sign out every other device
     PUT  /api/food-apis              session  lookup keys and model ("" clears one)
     POST /api/food-apis/test         session  { provider } → a live check
   ────────────────────────────────────────────────────────────────────────── */
import { gzip } from "node:zlib";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";
import { randomUUID, randomBytes, createHash } from "node:crypto";
import { sessions, sameSecret, hashPassword, checkHash, needsRehash, newToken, limiter } from "./auth.mjs";
import { createAuthCore, clientIp, passwordProblem } from "./authcore.mjs";
import { createPasskeys } from "./passkeys.mjs";
import { createAuthFlow, crossSite, cookieFor } from "./authflow.mjs";
import { parseIngest, earlyFromTotals } from "./apple.mjs";
import { DEFAULT_GOALS, GOAL_IDS } from "../js/metrics.js";
import { cleanManual, cleanStored, reviewItems, applyReview, setAppleSleep } from "../js/sources.js";
import { CLEAN, matchFoods } from "../js/library.js";
import { EXAMPLE_RECIPES, cleanRecipe } from "../js/recipes.js";
import { cleanPlan } from "../js/training.js";
import { cleanExerciseGroups } from "../js/liftstats.js";
import { readUpload, MAX_PHOTOS } from "./photos.mjs";
import { cleanSupplements } from "../js/supplements.js";
import { cleanProfile, PROFILE_KEYS } from "../js/profile.js";
import { cleanWeeklyGoals } from "../js/weekgoals.js";
import { cleanRoutine, DEFAULT_PRODUCTS, cleanProduct } from "../js/grooming.js";
import { upgradeGrooming, PRODUCTS_V } from "./groomupgrade.mjs";
import { cleanHydration } from "../js/hydration.js";
import { cleanStepPlan } from "../js/steps.js";
import { cleanReading } from "../js/reading.js";
import { DEFAULT_CATALOG } from "../js/achievements.js";
import { createFoodLookup, USDA_SIGNUP } from "./food.mjs";
import { createEstimator, AI_MODELS, DEFAULT_MODEL } from "./ai.mjs";
import { createLiftReader } from "./liftread.mjs";
import { setWeekStart } from "../js/week.js";
import { createBackups, PIN_DAYS, toExport, summarize, isEmpty as isEmptyLog, DATA_ITEMS, sealExport, isSealedExport, openSealedExport } from "./backup.mjs";
import { sealRecords, createRecordSeal } from "./sealrec.mjs";
import { sheetTables } from "./sheet.mjs";
import { createNotifier, CATEGORIES, localNow, ownerDay } from "./notify.mjs";
import { runRules, RULES } from "./notify-rules.mjs";
import { RECORD_CLEAN, cleanHQ, withoutSamples, KINDS as RECORD_KINDS, SENSITIVE_GROUPS, stripPrivate } from "../js/hq/records.js";
import { createFeeds, isFeedEvent } from "./calfeeds.mjs";
import { createVault } from "./vault.mjs";
import { ASK_MODELS } from "../js/hq/records.js";
import { withHistory } from "../js/hq/links.js";
import { stamp } from "./storeguard.mjs";
import { createJobs } from "./jobs.mjs";
import { apAlerts, jobFailureAlert } from "./notify-ap.mjs";
import { autopilotJob, applyOps, undoLog, serverProposals, mailBookings, appliedKeys } from "./autopilotsvc.mjs";
import { cleanShare, shareHtml } from "../js/hq/share.js";
import { sealExt, SEALED_COLLS } from "./sealext.mjs";
import { createRekey } from "./rekey.mjs";
import { createConnections } from "./connections.mjs";
import { createMailStore } from "./mailstore.mjs";
import { createGmail } from "./gmail.mjs";
import { createConnectApi } from "./connectapi.mjs";
import { createGcal } from "./gcal.mjs";
import { createFinanceSync } from "./simplefin.mjs";
import { createRules } from "./rules.mjs";
import { createEcosystem } from "./ecosystem.mjs";
import { createCompanion } from "./companion.mjs";
import { createDocs, readBytes, fileHeaders } from "./docs.mjs";
import { createSearch } from "./search.mjs";
import { createAssistant } from "./assistant.mjs";
import { createWeather } from "./weather.mjs";
import { createProtect } from "./protect.mjs";
import { runMigrations, idsOf, metaNamesOf, postMigrationCheck } from "./migrations.mjs";
import { createFeeds as createRadarFeeds } from "./radarfeeds.mjs";
import { categorize } from "../js/hq/wealthintel.js";
import { isGoogleEvent } from "../js/hq/gcalmap.js";

const KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_BODY = 40 * 1024 * 1024; // a 90-day per-sample export can run to tens of MB
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".wasm": "application/wasm", ".gz": "application/octet-stream", // Sprint 12: the on-device OCR engine (vendor/ocr)
};
/** What a phone needs to add the site to its home screen. Fetched without the
 *  sign-in cookie, so served to anyone — none of it holds any of your data. */
const PUBLIC_FILES = /^\/(manifest\.webmanifest|icons\/[\w-]+\.(png|svg)|js\/(login|webauthn|offline)\.js)$/; // offline.js holds no data: the offline page needs it before sign-in
const HEADERS = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "same-origin",
  "x-frame-options": "DENY",
  // Sprint 06: HTTPS only from here on (ignored by browsers over plain http, e.g. local use)
  "strict-transport-security": "max-age=31536000",
  "cross-origin-opener-policy": "same-origin",
  "cross-origin-resource-policy": "same-origin",
  "permissions-policy": "camera=(), microphone=(self), geolocation=(), payment=(), usb=(), serial=(), hid=(), bluetooth=(), midi=(), publickey-credentials-create=(self), publickey-credentials-get=(self), clipboard-write=(self)",
  "content-security-policy": [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src https://fonts.gstatic.com",
    "img-src 'self' data: blob:",
    "connect-src 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "worker-src 'self'",
    "manifest-src 'self'",
  ].join("; "),
};

/**
 * Sprint 12: the app page and the vendored OCR engine (vendor/ocr, whose worker compiles WebAssembly under its own
 * response's policy) may compile WebAssembly ('wasm-unsafe-eval' allows that and nothing else: no inline scripts, no
 * eval of JavaScript). Every other response keeps the strict policy above.
 */
const HEADERS_WASM = { ...HEADERS, "content-security-policy": HEADERS["content-security-policy"].replace("script-src 'self'", "script-src 'self' 'wasm-unsafe-eval'") };

/** What a dashboard default may be set to. */
const PREFS = {
  weightRange: ["30", "90", "all"],
  trendRange: [7, 30, 90],
  trendMetric: ["calories", "protein", "carbs", "fat", "fiber"],
  sleepN: [7, 14],
  showSample: [true, false],
  dayStart: [0, 1, 2, 3, 4, 5], // the hour your day ends: until then, it's still yesterday
  weekStart: [1, 0], // the day your week starts: 1 Monday, 0 Sunday
  appleSleep: [false, true], // Apple Health's nights fill the ones you haven't logged (js/sources.js); off unless you switch it on
};
export const DEFAULT_PREFS = { weightRange: "90", trendRange: 30, trendMetric: "calories", sleepN: 7, showSample: true, dayStart: 3, weekStart: 1, appleSleep: false };

// Library kinds (food, meal, reward, recipe, combo, product, book) plus every Ash HQ record kind
// (task, event, journal, txn… — js/hq/records.js). All share the items table and its route.
const ITEMS_CLEAN = { ...CLEAN, ...RECORD_CLEAN };
const ITEM_KINDS = Object.keys(ITEMS_CLEAN);
/** Who a history entry says made a change (the page sends _by for imports and automatic filing; anything else is "you"). */
const HIST_BY = ["you", "import", "rule", "mail", "sync", "match", "autopilot"];
const BIN_DAYS = 30;
/** What a day PUT (the log dialog) leaves alone unless it sends it: things edited elsewhere. */
const KEPT_ON_PUT = ["foods", "lifts", "workouts", "meas", "bodyFat", "bodyFatMethod", "checkin", "groom", "look", "water", "lytes", "dayType", "reading"];
const FOOD_KEYS = ["usdaKey", "anthropicKey", "fatsecretId", "fatsecretSecret"];

/**
 * `password` and `ingestToken` are the Railway variables: the starting
 * password and a fallback upload token. `foodEnv` holds the optional
 * lookup keys from Railway variables. Settings saved in the database win.
 * `storage` says where the log lives and whether it survives an update
 * (see storage.mjs). `fetch`, `makeClient` and `now` are for tests.
 */
export async function createApp({
  store, root, password, secret, ingestToken, requireAuth, foodEnv = {}, fetch, makeClient,
  storage = { persistent: true, where: store.kind }, version = "", now, backupSchedule = true, notifySchedule = true, pushFetch,
  calFetch, feedSchedule = true, jobSchedule = process.env.ASH_JOBS ? process.env.ASH_JOBS !== "0" : !process.env.NODE_TEST_CONTEXT, jobTickMs = Number(process.env.ASH_JOB_TICK_MS) || 30_000, google: googleCfg = {}, tokenKey = "", secretSource = "database", connSchedule = true, connAdapters = {}, assistantClient = null,
  publicUrl = "", securityReset = "", ecosystemFetch = null, outsideFetch = null, feedRequest = null, bootBackup = true, isolated = false,
}) {
  const sess = sessions(secret);
  const loginLimit = limiter(5, 60_000);
  const pwLimit = limiter(5, 60_000);

  // Held in memory (one instance) and written through to the database.
  const cfg = {
    auth: (await store.getMeta("auth")) || null, // { salt, hash, epoch, updatedAt }
    tokens: (await store.getMeta("tokens")) || [], // [{ id, name, token, createdAt, lastUsedAt, lastSync }]
    backupLinks: (await store.getMeta("backupLinks")) || [], // [{ id, name, token, createdAt, lastUsedAt }] — read-only
    prefs: { ...DEFAULT_PREFS, ...((await store.getMeta("prefs")) || {}) },
    food: (await store.getMeta("foodApis")) || {}, // { usdaKey, anthropicKey, anthropicModel, fatsecretId, fatsecretSecret, offEnabled }
  };
  // Weekly numbers on the server (the weekly notifications and digest) start on your week's first day.
  setWeekStart(cfg.prefs.weekStart);
  setAppleSleep(cfg.prefs.appleSleep === true);
  /** Lookup keys: Settings first, then Railway variables. */
  const foodKeys = () => {
    const out = { anthropicModel: cfg.food.anthropicModel || DEFAULT_MODEL, offEnabled: cfg.food.offEnabled !== false };
    for (const k of FOOD_KEYS) out[k] = cfg.food[k] || foodEnv[k] || "";
    return out;
  };
  const lookup = createFoodLookup({ store, keys: foodKeys, ...(fetch ? { fetch } : {}) });
  const estimator = createEstimator({ store, keys: foodKeys, ...(makeClient ? { makeClient } : {}) });
  const liftReader = createLiftReader({ keys: foodKeys, ...(makeClient ? { makeClient } : {}) });
  // One write at a time per day, so two quick edits can't overwrite each other.
  const locks = new Map();
  const withLock = (key, fn) => {
    const run = (locks.get(key) || Promise.resolve()).then(fn, fn);
    const tail = run.catch(() => {});
    locks.set(key, tail);
    tail.then(() => { if (locks.get(key) === tail) locks.delete(key); });
    return run;
  };
  // The vault first: what's sealed in the storage layer must open before anything (a backup) reads it.
  const vault = createVault({ tokenKey, secret: secret || randomBytes(32).toString("hex"), secretSource }); // no secret only in tests: a key for this process
  // synced email, drafts, logs and the security log are sealed in the storage layer from here on (sealext.mjs)
  if (!store.extRaw) sealExt(store, vault);
  const canary = await vault.checkCanary(store);
  if (canary.state === "changed") console.error("[vault] The encryption key changed: data sealed with the previous key can't be opened. See Settings → Security.");
  // records, days, photos and personal settings: sealed in the storage layer once you switch it on (sealrec.mjs)
  if (!store.recSeal) sealRecords(store, vault, { kinds: DATA_ITEMS });
  { const rs = (await store.recSeal.raw.getMeta("recordSeal")) || {}; store.recSeal.set(!!rs.on); store.recSeal.setEver(!!(rs.on || rs.since || rs.job)); }
  // test only: run the whole test suite with every write sealed (ASH_TEST_SEAL_RECORDS=1 npm test). Never set in production.
  if (process.env.ASH_TEST_SEAL_RECORDS === "1") store.recSeal.set(true);
  const bkKey = vault.domain("backups");
  // Sprint 06: upload tokens, backup links and lookup/AI keys are sealed in the database (their own key); in memory they're as before
  const secBox = vault.domain("secrets");
  const sealS = (v, aad) => (typeof v === "string" && v ? secBox.seal(v, aad) : v);
  const openS = (v, aad) => { if (typeof v !== "string" || !secBox.isSealed(v)) return { v, plain: typeof v === "string" && !!v }; try { return { v: secBox.open(v, aad) }; } catch { return { v: null, bad: true }; } };
  let reseal = false;
  const openList = (list, aadOf) => list.map((x) => { const r = openS(x.token, aadOf(x)); if (r.plain) reseal = true; return { ...x, token: r.v, ...(r.bad ? { unreadable: true } : {}) }; });
  cfg.tokens = openList(cfg.tokens, (t) => `token|${t.id}`);
  cfg.backupLinks = openList(cfg.backupLinks, (l) => `link|${l.id}`);
  for (const k of FOOD_KEYS) { const r = openS(cfg.food[k], `food|${k}`); if (r.plain) reseal = true; if (r.bad) delete cfg.food[k]; else if (r.v) cfg.food[k] = r.v; }
  const sealedList = (list, aadOf) => list.map(({ unreadable, ...x }) => ({ ...x, token: x.token == null ? null : sealS(x.token, aadOf(x)) }));
  const saveLinks = () => store.setMeta("backupLinks", sealedList(cfg.backupLinks, (l) => `link|${l.id}`));
  const saveFood = () => store.setMeta("foodApis", Object.fromEntries(Object.entries(cfg.food).map(([k, v]) => [k, FOOD_KEYS.includes(k) ? sealS(v, `food|${k}`) : v])));
  if (reseal) { await store.setMeta("tokens", sealedList(cfg.tokens, (t) => `token|${t.id}`)); await saveLinks(); await saveFood(); console.log("[vault] Sealed upload tokens, backup links and lookup keys that were stored plain."); }

  // Before this version touches anything, back up what's there (skipped if
  // nothing changed since the last backup). A failed backup is reported but
  // doesn't keep the site down.
  const notifier = createNotifier({ store, ...(now ? { now } : {}), ...(pushFetch ? { fetchImpl: pushFetch } : {}) });
  let protect = null; // data protection (server/protect.mjs), created just below
  const backupLog = { log: console.log, error: (...a) => { console.error(...a); notifier.event("backup-failed", { message: String(a.at(-1) ?? "unknown error").slice(0, 200) }); protect?.record({ kind: "backup", ok: false, alert: false, label: `A backup failed: ${String(a.at(-1) ?? "unknown error").slice(0, 160)}` }).catch(() => {}); } };
  const backups = createBackups({ store, persistent: storage.persistent, version, log: backupLog, ...(now ? { now } : {}),
    sealer: { on: () => store.recSeal.on, unreadable: () => store.recSeal.health.unreadable, keyId: bkKey.keyId, seal: (b, aad) => bkKey.sealBytes(b, aad), open: (b, aad) => bkKey.openBytes(b, aad) } });
  protect = createProtect({ store, backups, vault, version, ...(now ? { now: () => Number(now()) } : {}), notify: (d) => notifier.event("protect-alert", d) });
  const sealerHealth = () => store.recSeal?.health?.unreadable || 0;
  try { await protect.ensureKey(); await backups.policy(); } catch (e) { console.error("[protect] recovery key or retention policy:", e.message); }
  let bootVerify = null, bootVerifyTimer = null;
  if (bootBackup) try {
    // A new data format is a migration: the copy taken now is kept (protected) until you release it, even when the
    // pre-deploy step already took one (then nothing new is taken, as the data is unchanged and that copy is protected).
    const premigration = await protect.needsMigrationCopy();
    const b = await backups.take(version ? `Before update ${version.slice(0, 7)} started` : "When the server started", { kind: "boot", ...(premigration ? { protect: true, tag: "premigration", pinDays: PIN_DAYS } : {}) });
    if (b.snapshot) {
      console.log(`[backup] Backed up ${b.snapshot.summary.days} days before starting.`);
      await protect.record({ kind: "backup", ok: true, snapshotId: b.snapshot.id, label: b.snapshot.reason, sha256: b.snapshot.sum, bytes: b.snapshot.bytes, encrypted: !!b.snapshot.enc, detail: { records: b.snapshot.inv?.records ?? null, tag: b.snapshot.tag || null } });
      // verified (checksum, fingerprints, a test restore) shortly after the start, without holding it up
      if (jobSchedule) { const id = b.snapshot.id; bootVerifyTimer = setTimeout(() => { bootVerify = protect.verifyBackup(id, { label: "Backup taken when this version started: verified" }).catch((e) => console.error("[protect] boot verification:", e.message)); }, 20_000); bootVerifyTimer.unref?.(); }
    }
    await protect.markFormat();
  } catch (e) {
    console.error("[backup] Couldn't back up before starting:", e.message);
  }
  // Start-up migrations, then a check that every record and day is still there. The copy taken just above is the
  // way back; nothing is restored automatically (the owner is alerted and chooses).
  {
    let pre = null, preMeta = null;
    try { const d = await store.dump(); pre = idsOf(d); preMeta = metaNamesOf(d); } catch (e) { console.error("[migrate] couldn't count records before the migrations:", e.message); }
    await runMigrations(store);
    if (pre && (pre.days.size || Object.values(pre.kinds).some((x) => x.size))) try {
      const d = await store.dump();
      const c = postMigrationCheck(pre, idsOf(d), preMeta, metaNamesOf(d));
      const name = version ? `version ${version.slice(0, 7)}` : "this version";
      const n = (k, w) => `${k} ${w}${k === 1 ? "" : "s"}`;
      if (c.ok) await protect.record({ kind: "postdeploy", ok: true, label: `After ${name} started: every record, day and setting is still there (${n(c.records, "record")}, ${n(c.days, "day")})` });
      else await protect.record({ kind: "postdeploy", ok: false, label: `After ${name} started, some data is missing (${c.lost.slice(0, 3).join("; ")}). Nothing was changed back automatically: restore the backup taken when this version started from Settings → Data protection.` });
    } catch (e) { console.error("[migrate] couldn't check the records after the migrations:", e.message); }
  }
  if (backupSchedule) backups.start();

  // Sign-in state (Sprint 06): sessions kept on the server, two-step sign-in, passkeys, the security log.
  const core = await createAuthCore({ store, vault, ...(now ? { now } : {}) }).load();
  // SECURITY_RESET on Railway (lost authenticator and recovery codes): applied once per value, forgotten when removed.
  {
    const seen = await store.getMeta("securityResetSeen");
    if (securityReset) {
      const mark = createHash("sha256").update(`reset|${securityReset}`).digest("hex");
      if (seen !== mark) {
        await core.reset("SECURITY_RESET");
        await store.setMeta("securityResetSeen", mark);
        console.warn("[security] SECURITY_RESET: two-step sign-in is off and passkeys and sessions were removed. Sign in with your password, set it up again, then remove the variable.");
        notifier.event("sec-reset");
      }
    } else if (seen) await store.setMeta("securityResetSeen", null);
  }
  if (core.broken) console.error("[security] The security settings couldn't be opened (edited in the database, or TOKEN_KEY changed). New sign-ins are paused; see the recovery guide.");
  const recordSeal = createRecordSeal({ store, vault, backups, kinds: DATA_ITEMS, log: (t, d) => core.log(t, d), ...(now ? { now } : {}) });
  await recordSeal.boot({ resume: connSchedule });

  // Calendar subscriptions (read-only ICS addresses, kept on the server): refreshed every few hours.
  const feeds = createFeeds({ store, vault, ...(calFetch ? { fetchText: calFetch } : {}), ...(now ? { now } : {}), tz: async () => (await store.getMeta("notifySettings"))?.timeZone || null });
  if (feedSchedule) feeds.start();

  // Connections to outside accounts (Google, synthetic test accounts) and Ash Inbox.
  let conns = null;
  const mail = createMailStore({ store, ...(now ? { now } : {}), accounts: async () => (conns ? (await conns.list()).filter((c) => c.services.mail?.allowed).map((c) => ({ id: c.id, email: c.account, kind: c.kind })) : []) });
  const gmail = createGmail({ mail });
  const ownerTz = async () => (await store.getMeta("notifySettings"))?.timeZone || null;
  const gcal = createGcal({ store, tz: ownerTz });
  // bank balances and transactions (SimpleFIN): your import rules and history sort them, as with a CSV file
  const docs = createDocs({ store, vault });
  const search = createSearch({ store });
  const assistant = createAssistant({ store, keyFor: async () => foodKeys().anthropicKey, ...(assistantClient ? { clientFactory: assistantClient } : {}), ...(now ? { now } : {}) });
  // automation rules: new transactions, events and tasks (from any source) and new mail are offered to them
  const putRaw = store.putItem.bind(store);
  const RULE_KINDS = new Set(["txn", "event", "task"]);
  const rules = createRules({ store, putItem: putRaw, mail, gmail, conns: { get: (id) => conns.get(id), apiFor: (c) => conns.apiFor(c), runService: (...a) => conns.runService(...a) }, notifier, ...(now ? { now } : {}), hq: async () => cleanHQ((await store.getMeta("hq")) || {}) });
  store.putItem = async (kind, id, rec, ...rest) => {
    const fresh = RULE_KINDS.has(kind) && !(await store.getItem(kind, id));
    const r = await putRaw(kind, id, rec, ...rest);
    if (fresh && rec) rules.onItem(kind, rec).catch((e) => console.error("[rules]", e.message));
    return r;
  };
  conns = createConnections({ onSynced: ({ service }) => { if (service === "mail") rules.onMail().catch((e) => console.error("[rules]", e.message)); jobs?.trigger("sync"); }, store, vault, google: googleCfg, adapters: { mail: gmail, calendar: gcal, finance: { sync: async (a) => { const hq = cleanHQ((await store.getMeta("hq")) || {}); return createFinanceSync({ store, tz: ownerTz, categorize: (t, hist) => categorize(t, hq.wealth.rules, hist) }).sync(a); } }, ...connAdapters }, ...(now ? { now } : {}) });
  if (connSchedule) conns.start();
  // Sprint 09: background automation, in this process (no extra service): scheduled, after syncs, or run by you.
  // Only one worker runs it at a time (leases in the database), and its changes are written atomically with their history.
  var jobs = createJobs({ store, ...(now ? { now } : {}), tickMs: jobTickMs, settings: async () => cleanHQ((await store.getMeta("hq")) || {}).automation });
  jobs.register(autopilotJob({ store, mail, ...(now ? { now } : {}), onProposals: async ({ visible, review }) => {
    // what Autopilot found that matters soon becomes alerts (combined, discreet if you chose it; the notifier's limits apply)
    const hqs = cleanHQ((await store.getMeta("hq")) || {});
    const day = (await ownerDay(store, now ? now() : Date.now())).key;
    for (const a of apAlerts({ visible, review, day, discreet: hqs.privacy.discreet, departments: hqs.departments })) await notifier.emit(a).catch(() => {});
  } }));
  // Sprint 10: Ecosystem Bridge (Specular HQ, Entertainment OS). Off until you connect an app and switch categories on;
  // peers call /api/ecosystem/v1/* with a key you issued; Ash HQ pulls theirs with the key they issued (sealed).
  const companion = createCompanion({ store, vault, ...(now ? { now } : {}), secLog: (...a) => secLog(...a) }); // Sprint 11 §29
  // Sprint 12: weather (Open-Meteo) and radar feeds: fixed or owner-chosen public addresses, through netguard
  const weather = createWeather({ ...(outsideFetch ? { fetchImpl: outsideFetch } : {}), ...(now ? { now: () => Number(now()) } : {}) });
  const radarFeeds = createRadarFeeds({ ...(now ? { now: () => Number(now()) } : {}), ...(feedRequest ? { requestImpl: feedRequest } : {}) });
  const outsideLimit = limiter(40, 60_000); // requests a minute that reach an outside service (weather, place search, feeds)
  const eco = createEcosystem({ store, vault, backupHealth: () => protect.health(), ...(now ? { now } : {}), ...(ecosystemFetch ? { fetchImpl: ecosystemFetch } : {}), secLog: (...a) => secLog(...a) });
  jobs.register(eco.job());
  for (const j of protect.jobs({ sealerHealth })) jobs.register(j); // daily verification, weekly recovery rehearsal
  jobs.onFailure = async (def, st) => { const a = jobFailureAlert(def, st); if (a) await notifier.emit(a).catch(() => {}); };
  if (jobSchedule) jobs.start({ firstMs: Math.min(15_000, jobTickMs) });
  // whatever is still sealed with the older key (or not sealed yet) moves to the key in use, in the background
  const rekey = createRekey({ store, vault, mail, conns, feeds });
  /** What's protected how, and the key's state: never a key, a token or a secret address. */
  async function securityStatus() {
    const st = await rekey.status();
    const c = await vault.checkCanary(store);
    return {
      key: { source: vault.source === "TOKEN_KEY" ? "TOKEN_KEY" : secretSource === "env" ? "SESSION_SECRET" : "database", dedicated: vault.source === "TOKEN_KEY", outsideDb: vault.keyOutsideDb, id: vault.keyId, state: c.state, since: c.since || null, older: vault.hasOlder },
      migration: { pending: st.pending, detail: { connections: st.connections, feeds: st.feeds, documents: st.documents, rows: st.rows }, unreadable: st.unreadable + (store.sealHealth?.unreadable || 0), checkedAt: st.at, running: rekey.running() },
      sealed: SEALED_COLLS,
      documents: { count: (await store.listBlobs()).length, missing: (await docs.missing()).length },
      records: await recordSeal.status().catch((e) => ({ error: e.message })),
      backups: (await backups.status()).snapshots.reduce((a, x) => { a.total += 1; if (x.enc) a.encrypted += 1; if (x.sum) a.checked += 1; if (x.protect) a.protected += 1; return a; }, { total: 0, encrypted: 0, checked: 0, protected: 0 }),
      auth: {
        ...core.status(), open: isOpen(),
        password: { set: hasPassword(), source: cfg.auth?.hash ? "settings" : password ? "railway" : "none", updatedAt: cfg.auth?.updatedAt ?? null, strong: !!cfg.auth?.hash && !needsRehash(cfg.auth) },
        sessions: { active: core.list().filter((x) => x.state === "active").length },
        secretSource: secretSource === "env" ? "SESSION_SECRET" : "database",
      },
    };
  }
  if (connSchedule) setTimeout(() => rekey.run().catch((e) => console.error("[vault] re-sealing failed:", e.message)), 8_000).unref?.();
  const googleInfo = () => ({
    google: {
      configured: conns.google.configured, redirectUri: googleCfg.redirectUri || null,
      needs: [!googleCfg.clientId && "GOOGLE_CLIENT_ID", !googleCfg.clientSecret && "GOOGLE_CLIENT_SECRET", !googleCfg.redirectUri && "PUBLIC_URL"].filter(Boolean),
    },
    synthetic: { configured: true },
    simplefin: { configured: true }, // nothing to set up on the server: you paste a token from your own Bridge account
    vault: vault.source,
  });
  const connectApi = createConnectApi({
    store, conns, mail, gmail, gcal, json, readJson, redirect, googleInfo,
    onCalendarPurge: async (c) => { for (const e of await store.listItems("event")) if (String(e.gcal || "").startsWith(`${c.id}|`)) await store.deleteItem("event", e.id); },
    sessionOf: (req) => req.ashSession || "open", // Google's sign-in is tied to the session that started it
  });

  // Notifications: rules run every five minutes, and ~15 s after you log something.
  const notifyBase = () => ({ store, cfg, storage, at: now ? now() : Date.now(), log: console });
  let notifyRunning = null, soonTimer = null;
  const checkNotifications = () => {
    if (!notifyRunning) {
      notifyRunning = runRules(notifier, notifyBase()).then(() => notifier.digest())
        // Sprint 11 §22: scheduled rules due on your day (each runs once that day; the run log keeps it to once)
        .then(async () => { try { await rules.onSchedule((await ownerDay(store)).key); } catch (e) { console.error("[rules] schedule:", e.message); } })
        .catch((e) => console.error("[notify] check failed:", e.message))
        .finally(() => { notifyRunning = null; });
    }
    return notifyRunning;
  };
  const soon = () => { if (!notifySchedule) return; clearTimeout(soonTimer); soonTimer = setTimeout(checkNotifications, 15_000); soonTimer.unref?.(); };
  let notifyTimer = null;
  let firstCheck = null;
  if (notifySchedule) {
    notifyTimer = setInterval(checkNotifications, 5 * 60_000); notifyTimer.unref?.();
    firstCheck = setTimeout(checkNotifications, 20_000); firstCheck.unref?.();
  }
  const epoch = () => cfg.auth?.epoch ?? 0;
  const hasPassword = () => !!(cfg.auth?.hash || password);
  const isOpen = () => !hasPassword() && !requireAuth; // local use with no password anywhere
  const checkPassword = (given) => (cfg.auth?.hash ? checkHash(given, cfg.auth) : !!password && sameSecret(given, password, secret));
  const saveAuth = async (next) => { cfg.auth = next; await store.setMeta("auth", next); };
  const saveTokens = async () => store.setMeta("tokens", sealedList(cfg.tokens, (t) => `token|${t.id}`));

  // Passkeys check the site's own address: the configured public address in production, else the request's (local use).
  if (!publicUrl && googleCfg.redirectUri) publicUrl = new URL(googleCfg.redirectUri).origin;
  const rpFor = (req) => {
    if (publicUrl) { const u = new URL(publicUrl); return { origin: u.origin, rpID: u.hostname }; }
    const proto = String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim() || (req.socket.encrypted ? "https" : "http");
    const host = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim();
    return { origin: `${proto}://${host}`, rpID: host.replace(/:\d+$/, "").replace(/^\[|\]$/g, "") };
  };
  const passkeys = createPasskeys({ core, rpFor, ...(now ? { now } : {}) });
  const authflow = createAuthFlow({
    core, passkeys, notifier, checkPassword, hasPassword, isOpen, json, send, redirect, readText, readJson, ...(now ? { now } : {}),
    origins: publicUrl ? [new URL(publicUrl).origin] : [],
    // a password hash from before Sprint 06 is re-made with the stronger settings once it's entered correctly
    onPasswordOk: async (given) => { if (cfg.auth?.hash && needsRehash(cfg.auth)) await saveAuth({ ...cfg.auth, ...hashPassword(given) }); },
    legacyVerify: (token) => sess.verify(token, epoch()),
  });
  /** Sensitive actions (revealing a secret, downloading everything, replacing data) need a recent sign-in or confirmation. */
  const recent = (req, res) => authflow.recent(req.ashWho, res);
  const authCookie = (req, token, s) => cookieFor(req, "session", token, Math.max(60, Math.floor((core.expiresAt(s) - (now ? now() : Date.now())) / 1000)));
  /** Keep a deleted Ash HQ record for 30 days (sealed with the other personal ext rows). */
  async function toBin(kind, id) {
    try {
      const rec = await store.getItem(kind, id);
      if (!rec) return;
      const at = new Date(now ? now() : Date.now()).toISOString();
      const key = `${kind}:${id}:${Date.parse(at).toString(36)}`;
      await store.extPut("bin", [{ id: key, sort: at, tags: [kind], search: "", data: { kind, id, rec } }]);
      return key;
    } catch (e) { console.warn("bin: couldn't keep a deleted record:", e?.message); return null; }
  }
  /* trip shares (js/hq/share.js): meta "shares" holds each link's fingerprint, expiry and its sealed copy */
  const shareBox = vault.domain("shares");
  const SHARE_DAYS = [1, 3, 7, 14, 30, 90];
  async function serveShare(res, token) {
    const list = (await store.getMeta("shares")) || [];
    const fp = shareBox.mac(token);
    const sh = list.find((x) => x.fp === fp);
    const nowMs = now ? now() : Date.now();
    const page = (status, title, text) => { res.writeHead(status, { ...HEADERS, "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex, nofollow", "referrer-policy": "no-referrer", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; img-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'" }); res.end(`<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><body style="font:16px system-ui;margin:40px;max-width:520px"><h1 style="font-size:22px">${title}</h1><p>${text}</p></body>`); };
    if (!sh) return page(404, "Not available", "This link doesn't exist, or it was turned off.");
    if (Date.parse(sh.expiresAt) <= nowMs) return page(410, "This link has expired", "Ask the person who shared it for a new one.");
    let copy;
    try { copy = cleanShare(shareBox.open(sh.box, sh.id)); } catch { copy = null; }
    if (!copy) return page(404, "Not available", "This link can't be shown.");
    // counted (how many times it was opened, and when last), nothing about who
    const i = list.indexOf(sh);
    list[i] = { ...sh, views: (sh.views || 0) + 1, lastView: new Date(nowMs).toISOString() };
    await store.setMeta("shares", list);
    res.writeHead(200, { ...HEADERS, "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex, nofollow", "referrer-policy": "no-referrer", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; img-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'" });
    res.end(shareHtml(copy, { expires: sh.expiresAt }));
  }
  const binLabel = (r) => String(r?.name || r?.title || r?.merchant || r?.item || r?.program || r?.text || r?.symbol || "").slice(0, 120);
  const secLog = (type, detail, req) => core.log(type, detail, req);

  const isExport = (body) => !!body && typeof body === "object" && typeof body.days === "object" && body.days !== null && !Array.isArray(body.days);

  /**
   * Put an export back: Settings → Import, and Restore from the Google
   * Sheet. Backs up what's here first, so it can be undone from Backups.
   */
  async function importDoc(body, reason) {
    const days = {};
    for (const [k, d] of Object.entries(body.days)) if (KEY_RE.test(k)) days[k] = cleanStored(d);
    await backups.take(reason, { kind: "safety" });
    // A department export or a privacy-filtered copy is partial: it adds and updates what it
    // carries and never clears Health days (or anything else) it doesn't.
    if (body.partial === true) { for (const [k, d] of Object.entries(days)) await store.putDay(k, d); } else await store.replaceDays(days);
    if (body.goals) await store.setMeta("goals", cleanGoals(keepSupplements(body.goals, await store.getMeta("goals"))));
    // Exports since the food diary carry your library and training plan too.
    let items = 0;
    for (const kind of ITEM_KINDS) {
      for (const raw of Array.isArray(body.library?.[`${kind}s`]) ? body.library[`${kind}s`] : []) {
        const item = ITEMS_CLEAN[kind](raw);
        if (item) { await store.putItem(kind, item.id, item); items += 1; }
      }
    }
    if (body.plan !== undefined) await store.setMeta("trainingPlan", cleanPlan(body.plan));
    if (body.grooming !== undefined) await store.setMeta("grooming", body.grooming === null ? null : cleanRoutine(body.grooming));
    if (body.hq && typeof body.hq === "object") {
      // an off-site copy may leave money settings out (privacy): keep the ones already here rather than resetting them
      const prev = cleanHQ(await store.getMeta("hq"));
      await store.setMeta("hq", cleanHQ({ ...body.hq, wealth: body.hq.wealth ?? prev.wealth }));
    }
    // Backups and recovery copies also carry achievement settings and dashboard defaults.
    const tiers = cleanTiers(body.achievements?.tiers);
    if (tiers) await store.setMeta("achievementTiers", tiers);
    const ledger = body.achievements?.ledger;
    if (ledger && typeof ledger === "object" && ledger.entries && typeof ledger.entries === "object") {
      await store.setMeta("achievementLedger", { initializedAt: typeof ledger.initializedAt === "string" ? ledger.initializedAt : null, entries: ledger.entries });
    }
    if (body.prefs && typeof body.prefs === "object") {
      cfg.prefs = cleanPrefs(body.prefs, cfg.prefs);
      setWeekStart(cfg.prefs.weekStart);
      setAppleSleep(cfg.prefs.appleSleep === true);
      await store.setMeta("prefs", cfg.prefs);
    }
    await upgradeGrooming(store); // an export from before grooming version 2 is brought up to date
    return { days: Object.keys(days).length, items, partial: body.partial === true };
  }

  /** Record connections that appeared or disappeared during a request (connected, disconnected). */
  async function logConnChange(before, req) {
    try {
      const after = await conns.list();
      const had = new Set(before);
      for (const c of after) if (!had.has(c.id)) await secLog("integration.connected", { provider: c.provider || c.kind || "account", services: Object.keys(c.services || {}).filter((k) => c.services[k]?.allowed) }, req);
      const now2 = new Set(after.map((c) => c.id));
      for (const id of before) if (!now2.has(id)) await secLog("integration.disconnected", { id: String(id).slice(0, 6) }, req);
    } catch { /* logging is best effort */ }
  }

  async function handle(req, res) {
    const url = new URL(req.url, "http://x");
    const path = url.pathname;
    const method = req.method;

    if (path === "/healthz") {
      await store.ping();
      return send(res, 200, "ok", "text/plain");
    }
    // Which commit is serving, so a release can confirm the deploy went live (scripts/release.mjs). The short commit
    // of the code only (GitHub's deployment list shows the same): no settings, counts or data.
    if (path === "/healthz/version") {
      await store.ping();
      return send(res, 200, version ? version.slice(0, 12) : "unknown", "text/plain");
    }
    if (PUBLIC_FILES.test(path) && (method === "GET" || method === "HEAD")) return serveStatic(res, path);
    if (!hasPassword() && requireAuth) {
      return send(res, 503, "APP_PASSWORD is not set. Add it in Railway → Variables, then redeploy.", "text/plain");
    }

    // Sprint 10: Ecosystem Bridge machine routes ("/api/ecosystem/v1/capabilities", "/api/ecosystem/v1/changes",
    // "/api/ecosystem/v1/health"). No session: the caller is another app with a key you issued it; 401 without one.
    if (path.startsWith("/api/ecosystem/v1/")) { await eco.peerRoute(req, res, path, json); return; }
    // Sprint 12: Specular's provisional contract pushes signed messages here (the signature is the credential)
    if (path.startsWith("/bridge/v1/")) { if (await eco.bridgeRoute(req, res, path, json, readText)) return; return json(res, 404, { ok: false, error: "Not found" }); }
    // Sprint 11 §29: Shortcuts, widgets and a companion app, each with its own scoped key (glance, capture); 401 without one
    if (path.startsWith("/api/companion/v1/")) { await companion.route(req, res, path, json, readJson); return; }

    // A daily copy kept off this server (the Google Sheet fetches it every night).
    // The link can only download; an empty log is refused so a good copy is never replaced by nothing.
    if (path === "/api/backup.json") {
      if (method !== "GET") return json(res, 405, { error: "GET only" });
      const given = bearer(req) ?? url.searchParams.get("token");
      let match = null;
      for (const l of cfg.backupLinks) if (sameSecret(given, l.token, secret) && !match) match = l;
      if (!given || !match) return json(res, 401, { error: "Bad or missing backup link" });
      const p = await backups.collect();
      if (isEmptyLog(p)) return json(res, 409, { error: "Nothing's recorded yet: nothing sent, so your last copy stays as it was" });
      const at = new Date().toISOString();
      match.lastUsedAt = at;
      await saveLinks();
      // Journals, finances, relationships, trips and records marked private stay on the server
      // unless Settings → Ash HQ → Off-site copies lets them out.
      const doc = stripPrivate(toExport(p, at), cleanHQ(p.meta.hq).privacy.offsite);
      if (url.searchParams.get("sheet") === "1") return json(res, 200, { takenAt: at, summary: summarize(p), tables: sheetTables(doc), backup: doc });
      res.setHeader("content-disposition", `attachment; filename="ash-health-backup-${at.slice(0, 10)}.json"`);
      return json(res, 200, doc);
    }

    // The weekly encrypted archive kept outside Railway (the sheet script stores it in hidden tabs).
    // Same read-only backup link. Everything is inside, sealed to your recovery key, so Google
    // can't read it and the link alone can't open it. An empty log is refused, as above.
    if (path === "/api/offsite.ashx" || path === "/api/offsite/ack") {
      const given = bearer(req) ?? url.searchParams.get("token");
      let match = null;
      for (const l of cfg.backupLinks) if (sameSecret(given, l.token, secret) && !match) match = l;
      if (!given || !match) return json(res, 401, { error: "Bad or missing backup link" });
      if (path === "/api/offsite.ashx") {
        if (method !== "GET") return json(res, 405, { error: "GET only" });
        let out;
        try { out = await protect.offsiteServe({ via: match.name || "backup link" }); } catch (e) { return json(res, e.status || 500, { error: e.message }); }
        match.lastUsedAt = new Date().toISOString();
        await saveLinks();
        res.writeHead(200, { ...HEADERS, "content-type": "application/json", "cache-control": "no-store", "x-ash-sha256": out.sha256, "content-disposition": `attachment; filename="ash-hq-offsite-${out.at.slice(0, 10)}.ashx"` });
        return res.end(out.text);
      }
      if (method !== "POST") return json(res, 405, { error: "POST only" });
      const b = await readJson(req);
      return json(res, 200, await protect.offsiteAck({ sha256: b?.sha256, bytes: b?.bytes, where: b?.where }));
    }

    // Restore from the Google Sheet. The site's password is the key here (a backup link
    // only reads), so this still works on a brand-new site after everything was lost —
    // and the sheet's link is re-registered, so its nightly copies carry on.
    if (path === "/api/restore") {
      if (method !== "POST") return json(res, 405, { error: "POST only" });
      const ip = clientIp(req);
      if (pwLimit.blocked(ip)) return json(res, 429, { error: "Too many tries. Wait a minute." });
      const body = await readText(req, 30 * 1024 * 1024).then((t) => { try { return JSON.parse(t); } catch { return null; } });
      if (hasPassword() && !checkPassword(body?.password)) {
        pwLimit.fail(ip);
        await secLog("restore.fail", { from: "Google Sheet", why: "password" }, req);
        return json(res, 401, { error: "That's not the site's password" });
      }
      // with two-step sign-in on, the password alone can't replace your data either
      if (core.mfaOn()) {
        const r = await core.verifySecond(body?.code);
        if (!r.ok) {
          pwLimit.fail(ip);
          await secLog("restore.fail", { from: "Google Sheet", why: "code" }, req);
          return json(res, 401, { error: "Two-step sign-in is on, so restoring needs a code from your authenticator too. Update the Restore script from Settings → Backups, or restore from Ash HQ itself.", needsCode: true });
        }
      }
      if (!isExport(body?.backup)) return json(res, 400, { error: "That backup can't be read" });
      const r = await importDoc(body.backup, "Before restoring from your Google Sheet");
      notifier.event("restored", { from: "your Google Sheet", ...r });
      await secLog("restore.sheet", { days: r.days, items: r.items }, req);
      soon();
      const link = typeof body.link === "string" && /^[\w-]{20,200}$/.test(body.link) ? body.link : null;
      if (link && !cfg.backupLinks.some((l) => sameSecret(link, l.token, secret)) && cfg.backupLinks.length < 5) {
        cfg.backupLinks.push({ id: randomUUID(), name: "Google Sheet", token: link, createdAt: new Date().toISOString() });
        await saveLinks();
      }
      return json(res, 200, { ok: true, ...r });
    }

    if (path === "/api/ingest") {
      if (method !== "POST") return json(res, 405, { error: "POST only" });
      const given = bearer(req) ?? req.headers["x-ingest-token"] ?? url.searchParams.get("token");
      if (!cfg.tokens.length && !ingestToken) return json(res, 503, { error: "No upload token yet: create one in Settings → Apple Health" });
      // Check every token, so the time taken doesn't say which one matched.
      let match = null;
      for (const t of cfg.tokens) if (sameSecret(given, t.token, secret) && !match) match = t;
      const envMatch = !!ingestToken && sameSecret(given, ingestToken, secret);
      if (!given || (!match && !envMatch)) return json(res, 401, { error: "Bad or missing token" });
      let days, report;
      // your time zone (set from your browser), so timestamps sent in UTC land on the right day and hour
      const timeZone = (await notifier.settings())?.timeZone || "America/New_York";
      try {
        // sleep comes in only when you've switched "Sleep from Apple Health" on (Settings → Apple Health)
        ({ days, report } = parseIngest(await readJson(req), { timeZone, sleep: cfg.prefs?.appleSleep === true }));
      } catch (e) {
        notifier.event("ingest-failed", { message: e.message });
        return json(res, e.status || 400, { error: e.message });
      }
      const keys = Object.keys(days).sort();
      // each day remembers when Apple last sent it: a day last sent before it ended may be missing its evening
      const syncedAt = new Date().toISOString();
      for (const k of keys) days[k].syncedAt = syncedAt;
      if (keys.length) {
        // One sync at a time: each keeps the after-midnight split it didn't send (a day-grouped
        // export, or a metric it doesn't carry) from what's stored, field by field.
        // A whole-day total sent before your day-start hour is all after midnight: it's recorded as
        // such for today's calendar date, so those steps count toward the day before, once.
        const here = localNow(timeZone, now ? now() : Date.now());
        const dayStart = cfg.prefs?.dayStart ?? 3;
        await withLock("apple-ingest", async () => {
          for (const k of keys) {
            const stored = (await store.getDay(k))?.apple?.earlyHours;
            const snap = k === here.key ? earlyFromTotals(days[k], stored, { hour: Math.floor(here.minutes / 60), dayStart }) : null;
            if (stored && typeof stored === "object") days[k].earlyHours = { ...stored, ...(days[k].earlyHours || {}) };
            if (snap) days[k].earlyHours = { ...(days[k].earlyHours || {}), ...snap };
          }
          await store.mergeApple(days);
        });
        soon();
      }
      await recordSeen(report);
      const source = /auto.?export/i.test(req.headers["user-agent"] || "") ? "Health Auto Export" : "Apple Health";
      const lastSync = {
        at: new Date().toISOString(), source, days: keys.length, from: keys[0] ?? null, to: keys.at(-1) ?? null,
        workouts: report.workouts, ignored: Object.keys(report.ignored),
        detail: { samples: report.samples || {}, rawWorkouts: report.rawWorkouts || [], offsets: report.offsets || {}, converted: report.converted || 0, timeZone },
      };
      await store.setMeta("lastSync", { ...lastSync, token: match ? match.name : "Railway variable" });
      if (match) {
        match.lastUsedAt = lastSync.at;
        match.lastSync = lastSync;
        await saveTokens();
      }
      return json(res, 200, { ok: true, ...lastSync });
    }

    // a trip share link: the frozen copy you chose, nothing else (no session; the unguessable token is the key)
    const shm = method === "GET" && path.match(/^\/s\/([A-Za-z0-9_-]{30,80})$/);
    if (shm) return serveShare(res, shm[1]);

    // sign-in pages, the code step, passkeys and sign-out (authflow.mjs)
    const pub = await authflow.handlePublic(req, res, path, method);
    if (pub !== false) return pub;

    const who = await authflow.authenticate(req, res);
    if (!who) {
      if (path.startsWith("/api/")) return json(res, 401, { error: "Signed out", ...(req.signedOutElsewhere ? { signedOutElsewhere: true } : {}) });
      return redirect(res, "/login");
    }
    req.ashWho = who;
    req.ashSession = who.s?.id || "open";

    if (path.startsWith("/api/")) {
      // Defence in depth against cross-site requests: the browser's own word (Sec-Fetch-Site, Origin) first,
      if (method !== "GET" && method !== "HEAD" && crossSite(req, publicUrl ? [new URL(publicUrl).origin] : [])) return json(res, 403, { error: "Refused: that request came from another site" });
      // then cross-site pages can't send a JSON body without a preflight this
      // server never approves, so requiring JSON on writes stops CSRF.
      // A document upload is raw bytes instead, so it carries a custom header: that also needs a preflight.
      const upload = (path === "/api/docs/file" || path === "/api/docs/archive") && method === "POST" && req.headers["x-ash-upload"] === "1" && /^application\/octet-stream\b/.test(req.headers["content-type"] || "");
      if ((method === "POST" || method === "PUT" || method === "PATCH") && !upload && !/^application\/json\b/.test(req.headers["content-type"] || "")) {
        return json(res, 415, { error: "Send application/json" });
      }
      return api(req, res, method, path);
    }

    if (method !== "GET" && method !== "HEAD") return send(res, 405, "Method not allowed", "text/plain");
    return serveStatic(res, path);
  }

  async function api(req, res, method, path) {
    if (path === "/api/state" && method === "GET") {
      await seedRecipes();
      await seedProducts();
      const [s, library, plan, tiers, catalog, ledger, bst, recovery, grooming, hq] = await Promise.all([
        store.getAll(), loadLibrary(), store.getMeta("trainingPlan"), store.getMeta("achievementTiers"),
        store.getMeta("achievementCatalog"), store.getMeta("achievementLedger"), backups.status(), backups.recovery(),
        store.getMeta("grooming"), store.getMeta("hq"),
      ]);
      const k = foodKeys();
      return jsonGz(req, res, 200, {
        days: s.days, goals: { ...DEFAULT_GOALS, ...(s.goals || {}) }, lastSync: s.lastSync,
        prefs: cfg.prefs, storage: store.kind, open: isOpen(), ...(isolated ? { isolated: true } : {}),
        library, plan: plan || null, grooming: grooming || null, hq: cleanHQ(hq),
        achievements: { tiers: tiers || {}, catalog: catalog || [], ledger: ledger || { initializedAt: null, entries: {} } },
        lookup: { usda: k.usdaKey ? "key" : "demo", fatsecret: !!(k.fatsecretId && k.fatsecretSecret), off: k.offEnabled, ai: !!k.anthropicKey },
        backup: { persistent: storage.persistent, where: storage.where, everyHours: bst.everyHours, lastAt: bst.lastAt, count: bst.count, recovery },
        notify: { unread: (await notifier.list()).unread },
        photos: await store.listPhotos(),
      });
    }
    if (path === "/api/photos" && method === "GET") return json(res, 200, { photos: await store.listPhotos() });
    if (path === "/api/photos" && method === "POST") {
      const up = readUpload(await readJson(req));
      if (up.error) return json(res, 400, { error: up.error });
      if ((await store.listPhotos()).length >= MAX_PHOTOS) return json(res, 409, { error: `You have ${MAX_PHOTOS} photos — delete some first` });
      await store.putPhoto(up.info, up.data);
      return json(res, 200, { ok: true, photo: up.info });
    }
    const pm = path.match(/^\/api\/photos\/(ph_[\w-]{6,40})$/);
    if (pm) {
      if (method === "GET") {
        const p = await store.getPhoto(pm[1]);
        if (!p) return json(res, 404, { error: "No such photo" });
        res.writeHead(200, { ...HEADERS, "content-type": "image/jpeg", "content-length": p.data.length, "cache-control": "private, no-store, max-age=0", "content-disposition": `inline; filename="${p.info.date}-${p.info.pose}.jpg"` });
        return res.end(p.data);
      }
      if (method === "DELETE") {
        await store.deletePhoto(pm[1]);
        return json(res, 200, { ok: true });
      }
    }
    if (path.startsWith("/api/security/") || path === "/api/sessions/revoke") {
      if (path === "/api/sessions/revoke" || path === "/api/security/sessions/others") {
        // sign out every other session, and give this one a new cookie too (in case this one was copied)
        if (method !== "POST") return json(res, 405, { error: "POST only" });
        const n = await core.revokeAll({ except: req.ashWho.s?.id, by: "you" });
        await core.closeLegacy();
        await saveAuth({ ...(cfg.auth || {}), epoch: epoch() + 1 }); // cookies from before Sprint 06 too
        if (req.ashWho.s) res.setHeader("set-cookie", authCookie(req, await core.rotate(req.ashWho.s), req.ashWho.s));
        await secLog("sessions.revoked", { count: n }, req);
        notifier.event("sessions-revoked");
        return json(res, 200, { ok: true, count: n });
      }
      const r = await authflow.handleApi(req, res, method, path, req.ashWho);
      if (r !== false) return r;
    }
    if (path.startsWith("/api/backups")) return backupApi(req, res, method, path);
    if (path.startsWith("/api/protect")) return protectApi(req, res, method, path);
    if (path.startsWith("/api/notifications") || path.startsWith("/api/push")) return notifyApi(req, res, method, path);
    if (path.startsWith("/api/settings") || path.startsWith("/api/tokens") || path.startsWith("/api/backup-links") || path.startsWith("/api/prefs")
      || path === "/api/password" || path.startsWith("/api/food-apis")) {
      return settingsApi(req, res, method, path);
    }
    const m = path.match(/^\/api\/days\/(\d{4}-\d{2}-\d{2})$/);
    if (m && KEY_RE.test(m[1])) {
      const key = m[1];
      if (method === "PUT" || method === "PATCH") {
        const body = await readJson(req);
        if (!body || typeof body !== "object" || Array.isArray(body)) return json(res, 400, { error: "Send an object" });
        const manual = await withLock(key, async () => {
          const prev = (await store.getDay(key))?.manual || {};
          // PUT replaces what you logged in the day dialog but keeps everything it doesn't edit
          // (the diary, lifts, workouts, measurements, body fat, the check-in, grooming) unless sent;
          // PATCH changes only the fields sent (null clears one) — and only the supplements and
          // grooming steps and drinks sent, so two taps in quick succession can't undo the first.
          const kept = Object.fromEntries(KEPT_ON_PUT.filter((k) => !(k in body) && k in prev).map((k) => [k, prev[k]]));
          const merge = (k) => (body[k] && typeof body[k] === "object" ? { ...prev[k], ...body[k] } : k in body ? body[k] : prev[k]);
          const next = method === "PUT"
            ? cleanManual({ ...kept, ...body })
            : cleanManual({ ...prev, ...body, supps: merge("supps"), groom: merge("groom"), water: merge("water"), lytes: merge("lytes"), reading: merge("reading") });
          await store.putManual(key, next);
          await countUses(prev.foods, next.foods);
          return next;
        });
        soon();
        return json(res, 200, { ok: true, manual });
      }
      if (method === "DELETE") {
        await withLock(key, () => store.putManual(key, {}));
        soon();
        return json(res, 200, { ok: true });
      }
    }
    if (path === "/api/library" && method === "GET") return json(res, 200, await loadLibrary());
    if (path === "/api/calfeeds" || path.startsWith("/api/calfeeds/")) return feedApi(req, res, method, path);
    if (path === "/api/connections" || path.startsWith("/api/connections/") || path.startsWith("/api/connect/") || path.startsWith("/api/mail/") || path.startsWith("/api/calendar/")) {
      // connecting a bank is a sensitive change: confirm it's you first
      if (path === "/api/connections/simplefin" && method === "POST" && !recent(req, res)) return;
      const before = (method !== "GET" && /^\/api\/connections(\/|$)/.test(path)) || path === "/api/connect/google/callback" ? (await conns.list()).map((c) => c.id) : null;
      const r = await connectApi.handle(req, res, method, path, new URL(req.url, "http://x"));
      if (before) await logConnChange(before, req, path, method);
      if (r !== false) return r;
    }
    if (path === "/api/ask" && method === "POST") {
      try {
        const body = await readJson(req);
        return json(res, 200, await assistant.ask(body?.messages, { from: typeof body?.from === "string" ? body.from.slice(0, 20) : undefined }));
      } catch (e) { return json(res, e.status || 500, { error: e.message || "Ash AI couldn't answer" }); }
    }
    if (path === "/api/ask/usage" && method === "GET") {
      const u = await assistant.usage();
      return json(res, 200, { today: u.today, month: u.month, models: ASK_MODELS, keySet: !!foodKeys().anthropicKey });
    }
    /* Sprint 12: weather, only when switched on, only for coordinates the page sends (places you chose) */
    if ((path === "/api/weather" || path === "/api/weather/search") && method === "GET") {
      const hqs = cleanHQ((await store.getMeta("hq")) || {});
      if (!hqs.weather.on) return json(res, 409, { off: true, error: "Weather is off. Switch it on in Personalize → Weather." });
      if (outsideLimit.blocked("weather")) return json(res, 429, { error: "Too many weather requests. Wait a minute." });
      outsideLimit.fail("weather");
      const u = new URL(req.url, "http://x");
      if (path === "/api/weather") return json(res, 200, await weather.forecast(Number(u.searchParams.get("lat")), Number(u.searchParams.get("lng"))));
      try { return json(res, 200, { results: await weather.search(u.searchParams.get("q")) }); }
      catch (e) { return json(res, 502, { error: e.message || "The place search couldn't be reached." }); }
    }
    /* Sprint 12: the Opportunity Radar's feeds (only the ones you added; items are suggestions until you save one) */
    if (path === "/api/radar/feeds" && method === "GET") {
      if (outsideLimit.blocked("feeds")) return json(res, 429, { error: "Too many feed requests. Wait a minute." });
      outsideLimit.fail("feeds");
      const hqs = cleanHQ((await store.getMeta("hq")) || {});
      return json(res, 200, { feeds: await radarFeeds.readAll(hqs.radar.feeds) });
    }
    if (path === "/api/radar/check" && method === "POST") {
      if (outsideLimit.blocked("feeds")) return json(res, 429, { error: "Too many feed requests. Wait a minute." });
      outsideLimit.fail("feeds");
      const body = await readJson(req).catch(() => ({}));
      const url = String(body?.url || "").trim().slice(0, 500);
      if (!/^https:\/\/[^\s/?#]+\.[^\s/?#]+/i.test(url)) return json(res, 400, { error: "Use the feed's full https:// address." });
      const r = await radarFeeds.one(url, { fresh: true });
      return json(res, r.ok ? 200 : 422, r.ok ? { ok: true, title: r.title, count: r.items.length, sample: r.items.slice(0, 3).map((i) => i.title) } : { error: r.error });
    }
    /* Sprint 12 §8: what this running server can show about itself, for checking a deployment from the inside.
       Counts, states and dates only: no record content, no keys, no addresses, no account names. */
    if (path === "/api/system/check" && method === "GET") {
      const t0 = Date.now();
      let db;
      try { await store.ping(); db = { ok: true, kind: store.kind, ms: Date.now() - t0, persistent: !!storage.persistent }; } catch { db = { ok: false, kind: store.kind, error: "The database didn't answer." }; }
      let records = 0, kinds = 0, unreadable = 0;
      for (const k of DATA_ITEMS) { try { const n = (await store.listItems(k)).length; records += n; if (n) kinds++; } catch { unreadable++; } }
      let days = null; try { const all = await store.getAll(); days = Object.keys(all?.days || {}).length; } catch { /* counted where the store can */ }
      const sec = core.status();
      const bk = await backups.status().catch(() => null);
      const js = await jobs.status().catch(() => null);
      const cs = await conns.list().catch(() => []);
      return json(res, 200, {
        checkedAt: new Date().toISOString(), version: version ? version.slice(0, 12) : null, startedAt: new Date(Date.now() - process.uptime() * 1000).toISOString(), node: process.version,
        database: db, records: { total: records, kinds, unreadable, days },
        signIn: { password: hasPassword(), twoStep: sec.mfa.on, recoveryLeft: sec.mfa.recoveryLeft, passkeys: sec.passkeys.length, sessions: core.list().length },
        encryption: { keyOutsideDatabase: !!vault.keyOutsideDb, keyId: vault.keyId ? String(vault.keyId).slice(0, 8) : null, olderKey: !!vault.hasOlder, recordsSealed: !!store.recSeal?.on, unreadableSealed: store.recSeal?.health?.unreadable || 0 },
        backups: bk ? { persistent: bk.persistent, everyHours: bk.everyHours, lastAt: bk.lastAt, count: bk.count ?? bk.snapshots?.length ?? null } : null,
        jobs: js ? { scheduler: !!jobSchedule, paused: !!js.paused, list: (js.jobs || []).map((j) => ({ id: j.id, lastOkAt: j.lastOkAt, failures: j.failures, paused: j.paused })) } : null,
        connections: cs.map((c) => ({ provider: c.provider, kind: c.kind || null, status: c.status || null, synthetic: !!c.synthetic, services: Object.fromEntries(Object.entries(c.services || {}).map(([k, v]) => [k, { allowed: !!v?.allowed, lastOk: v?.lastOk || null, failing: !!(v?.lastError && (!v?.lastOk || v?.lastTry > v?.lastOk)) }])) })),
      });
    }
    if (path === "/api/ask/log" && method === "GET") {
      const u = new URL(req.url, "http://x");
      return json(res, 200, await assistant.log({ cursor: u.searchParams.get("cursor") || undefined }));
    }
    if (path === "/api/ask/log" && method === "DELETE") return json(res, 200, { ok: true, removed: await assistant.clearLog() });
    if (path === "/api/search" && method === "GET") {
      const u = new URL(req.url, "http://x");
      const q = (u.searchParams.get("q") || "").slice(0, 200), scope = u.searchParams.get("scope") || "all", cursor = u.searchParams.get("cursor") || undefined;
      const limit = Math.min(50, Number(u.searchParams.get("limit")) || 20);
      const [records, mail, eco] = await Promise.all([scope === "mail" ? null : search.records(q, { cursor: scope === "records" ? cursor : 0, limit }), scope === "records" ? null : search.mail(q, { cursor: scope === "mail" ? cursor : undefined, limit }), scope === "all" && !cursor ? search.eco(q, { limit: 10 }) : null]);
      return json(res, 200, { q, records, mail, ...(eco ? { eco } : {}) });
    }
    if (path === "/api/docs/file" && method === "POST") {
      // a document's file: raw bytes, checked, cleaned and encrypted before storing
      const u = new URL(req.url, "http://x");
      const r = await docs.put(await readBytes(req), { name: u.searchParams.get("name") || "", identity: u.searchParams.get("identity") === "1" });
      return r.error ? json(res, r.status, { error: r.error }) : json(res, 200, { ok: true, file: r.info });
    }
    if (path === "/api/docs/archive" && method === "GET") {
      // every document file, decrypted, in one .zip you keep somewhere private (identity documents only if asked)
      if (!recent(req, res)) return;
      const u = new URL(req.url, "http://x");
      await secLog("export.documents", { identity: u.searchParams.get("identity") === "1" }, req);
      const a = await docs.archive({ identity: u.searchParams.get("identity") === "1" });
      res.writeHead(200, { ...HEADERS, "content-type": "application/zip", "content-disposition": `attachment; filename="ash-hq-documents-${new Date().toISOString().slice(0, 10)}.zip"`, "content-length": String(a.zip.length), "cache-control": "no-store", "x-ash-files": String(a.count), "x-ash-skipped": String(a.skipped) });
      return res.end(a.zip);
    }
    if (path === "/api/docs/archive" && method === "POST") {
      if (!recent(req, res)) return;
      try { return json(res, 200, { ok: true, ...(await docs.restore(await readBytes(req, 400 * 1024 * 1024))) }); }
      catch (e) { return json(res, e.status || 400, { error: e.message || "That archive couldn't be restored" }); }
    }
    if (path === "/api/docs/missing" && method === "GET") return json(res, 200, { missing: await docs.missing() });
    if (path === "/api/activate" && method === "GET") {
      // the real state of every setup step, and each connection's health: values to copy, never secrets
      const proto = String(req.headers["x-forwarded-proto"] || "").split(",")[0] || (req.socket.encrypted ? "https" : "http");
      const here = `${proto}://${req.headers["x-forwarded-host"] || req.headers.host}`;
      const origin = googleCfg.redirectUri ? new URL(googleCfg.redirectUri).origin : here;
      const hq = cleanHQ((await store.getMeta("hq")) || {});
      const list = await conns.list();
      const events = await store.listItems("event");
      const txns = await store.listItems("txn"), accts = await store.listItems("account");
      const health = [];
      for (const c of list) {
        const counts = {};
        if (c.services.mail) { counts.threads = await store.extCount("mthr", { tags: [`acct:${c.id}`] }); counts.messages = await store.extCount("mmsg", { tags: [`acct:${c.id}`] }); }
        if (c.services.calendar) counts.events = events.filter((e) => String(e.gcal || "").startsWith(`${c.id}|`)).length;
        if (c.services.finance) { counts.accounts = accts.filter((a) => String(a.extId || "").startsWith(`sf:${c.id}|`)).length; counts.txns = txns.filter((t) => t.importId === `sf:${c.id}`).length; }
        const raw = await conns.get(c.id);
        health.push({ id: c.id, counts, calendars: (raw?.services?.calendar?.cp?.cals || []).length, recovered: raw?.services?.mail?.cp?.recovered || null });
      }
      const rulesList = await store.listItems("autorule");
      const sec = await securityStatus();
      return json(res, 200, {
        key: sec.key, migration: { pending: sec.migration.pending },
        google: { ...googleInfo().google, callback: `${origin}/api/connect/google/callback`, origin, here },
        connections: list, health,
        finance: { imports: hq.wealth.imports.length, txns: txns.length, accounts: accts.length, holdings: (await store.listItems("holding")).length, business: accts.filter((a) => a.scope === "business").length },
        ai: { on: hq.ai.on, keySet: !!foodKeys().anthropicKey, allowed: Object.keys(hq.ai.allow || {}).length },
        rules: { total: rulesList.length, on: rulesList.filter((x) => x.on).length },
        feeds: (await feeds.list()).length,
      });
    }
    if (path === "/api/security" && method === "GET") return json(res, 200, await securityStatus());
    if (path === "/api/security/records" && method === "GET") return json(res, 200, await recordSeal.status());
    if ((path === "/api/security/records/encrypt" || path === "/api/security/records/decrypt") && method === "POST") {
      // encrypting (or decrypting) every record: a protected backup first, each value checked, nothing deleted
      if (!recent(req, res)) return;
      const enc = path.endsWith("/encrypt");
      if ((await readJson(req))?.confirm !== (enc ? "encrypt" : "decrypt")) return json(res, 400, { error: "This needs confirming" });
      try { return json(res, 200, { ok: true, job: await (enc ? recordSeal.encryptAll() : recordSeal.decryptAll()), status: await recordSeal.status() }); }
      catch (e) { return json(res, e.status || 500, { error: e.message }); }
    }
    if (path === "/api/security/backups/seal-older" && method === "POST") {
      if (!recent(req, res)) return;
      if (!store.recSeal.on) return json(res, 409, { error: "Encrypt your records first: backups are sealed with the same switch." });
      const r = await backups.sealOlder();
      await secLog("backups.sealed", { sealed: r.sealed, failed: r.failed.length }, req);
      return json(res, 200, { ok: true, ...r });
    }
    if (path === "/api/export/sealed" && method === "POST") {
      // your data as it is now, in a file only your passphrase opens
      if (!recent(req, res)) return;
      const b = await readJson(req);
      const problem = passwordProblem(b?.passphrase);
      if (problem) return json(res, 400, { error: problem.replace("password", "passphrase") });
      const at = new Date().toISOString();
      const file = sealExport(toExport(await backups.collect(), at), b.passphrase);
      await secLog("export.sealed", { what: "current data" }, req);
      res.writeHead(200, { ...HEADERS, "content-type": "application/json", "cache-control": "no-store", "content-disposition": `attachment; filename="ash-hq-sealed-${at.slice(0, 10)}.json"` });
      return res.end(JSON.stringify(file));
    }
    if (path === "/api/security/rekey" && method === "POST") return json(res, 200, { ok: true, ...(await rekey.run()) });
    if (path === "/api/security/reset-key" && method === "POST") {
      // after a lost key, start again with the one in use: nothing is deleted; what the old key sealed stays unreadable
      if (!recent(req, res)) return;
      const b = await readJson(req);
      if (b?.confirm !== "start-fresh") return json(res, 400, { error: "This needs confirming" });
      await vault.resetCanary(store);
      await secLog("key.reset", {}, req);
      return json(res, 200, { ok: true });
    }
    const dfm = path.match(/^\/api\/docs\/file\/(f[0-9a-f]{16})$/);
    if (dfm) {
      if (method === "GET") {
        const f = await docs.get(dfm[1]);
        if (!f) return json(res, 404, { error: "That file isn't here" });
        res.writeHead(200, { ...HEADERS, ...fileHeaders(f.info, { inline: new URL(req.url, "http://x").searchParams.get("inline") === "1" }) });
        return res.end(f.data);
      }
      if (method === "DELETE") { await docs.remove(dfm[1]); return json(res, 200, { ok: true }); }
    }
    if (path.startsWith("/api/rules/")) {
      if (path === "/api/rules/test" && method === "POST") {
        const b = await readJson(req);
        return json(res, 200, await rules.dryRun({ ...(b?.rule || {}), id: "test", name: String(b?.rule?.name || "This rule").slice(0, 120), external: b?.rule?.external === true }, { days: Number(b?.days) || 30 }));
      }
      if (path === "/api/rules/log" && method === "GET") {
        const u = new URL(req.url, "http://x");
        return json(res, 200, await rules.history({ rule: u.searchParams.get("rule") || undefined, cursor: u.searchParams.get("cursor") || undefined }));
      }
      // Sprint 11 §22: approve or skip a run that was waiting for your OK
      if (path === "/api/rules/decide" && method === "POST") {
        const b = await readJson(req);
        if (!["approve", "skip"].includes(b?.verdict) || typeof b?.id !== "string" || b.id.length > 200) return json(res, 400, { error: "Say approve or skip" });
        const r = await rules.decide(b.id, b.verdict);
        return json(res, r.error ? 409 : 200, r);
      }
      const bm = path.match(/^\/api\/rules\/([\w-]{1,60})\/backfill$/);
      if (bm && method === "POST") {
        const b = await readJson(req);
        if (b?.confirm !== true) return json(res, 400, { error: "Applying a rule to older items needs confirming" });
        const r = await rules.backfill(bm[1], { days: Number(b?.days) || 30 });
        return json(res, r.error ? 404 : 200, r);
      }
      return json(res, 404, { error: "Not found" });
    }
    // trip share links: list (no tokens), create (needs a recent sign-in: it publishes), turn off
    if (path === "/api/shares" && method === "GET") {
      const nowMs = now ? now() : Date.now();
      const list = (await store.getMeta("shares")) || [];
      return json(res, 200, { days: SHARE_DAYS, shares: list.map((x) => ({ id: x.id, tripId: x.tripId, label: x.label, parts: x.parts, createdAt: x.createdAt, expiresAt: x.expiresAt, expired: Date.parse(x.expiresAt) <= nowMs, views: x.views || 0, lastView: x.lastView || null })) });
    }
    if (path === "/api/shares" && method === "POST") {
      if (!(await recent(req, res))) return;
      const b = await readJson(req);
      const copy = cleanShare(b?.copy);
      if (!copy || typeof b?.tripId !== "string" || !/^[\w-]{1,60}$/.test(b.tripId)) return json(res, 400, { error: "That share can't be made" });
      if (b?.confirm !== true) return json(res, 400, { error: "Publishing a link needs confirming" });
      const days = SHARE_DAYS.includes(Number(b.days)) ? Number(b.days) : 7;
      const nowMs = now ? now() : Date.now();
      const token = randomBytes(32).toString("base64url");
      const id = `sh_${randomBytes(6).toString("hex")}`;
      const list = ((await store.getMeta("shares")) || []).filter((x) => Date.parse(x.expiresAt) > nowMs - 30 * 86_400_000).slice(-49);
      list.push({ id, tripId: b.tripId, label: String(b.label || "").slice(0, 60), parts: copy.parts, fp: shareBox.mac(token), box: shareBox.seal(copy, id), createdAt: new Date(nowMs).toISOString(), expiresAt: new Date(nowMs + days * 86_400_000).toISOString(), views: 0 });
      await store.setMeta("shares", list);
      await secLog("share.created", { id, days, parts: copy.parts }, req);
      return json(res, 200, { ok: true, id, path: `/s/${token}`, expiresAt: list.at(-1).expiresAt });
    }
    const shd = path.match(/^\/api\/shares\/(sh_[a-f0-9]{12})$/);
    if (shd && method === "DELETE") {
      const list = (await store.getMeta("shares")) || [];
      const next = list.filter((x) => x.id !== shd[1]);
      if (next.length === list.length) return json(res, 404, { error: "No such link" });
      await store.setMeta("shares", next);
      await secLog("share.revoked", { id: shd[1] }, req);
      return json(res, 200, { ok: true });
    }

    // Recently deleted: Ash HQ records you deleted, kept (sealed) for 30 days so a mistake can be undone
    if (path === "/api/bin" && method === "GET") {
      const cutoff = new Date((now ? now() : Date.now()) - BIN_DAYS * 86_400_000).toISOString();
      const { rows } = await store.extList("bin", { limit: 200 });
      const old = rows.filter((r) => r.sort < cutoff).map((r) => r.id);
      if (old.length) await store.extDelete("bin", old);
      return json(res, 200, { days: BIN_DAYS, items: rows.filter((r) => r.sort >= cutoff).map((r) => ({ key: r.id, kind: r.data?.kind, id: r.data?.id, at: r.sort, label: binLabel(r.data?.rec), label2: RECORD_KINDS[r.data?.kind]?.label || r.data?.kind })) });
    }
    if (path === "/api/bin/restore" && method === "POST") {
      const b = await readJson(req);
      const key = typeof b?.key === "string" ? b.key.slice(0, 200) : "";
      const row = key ? await store.extGet("bin", key) : null;
      if (!row?.data?.rec || !RECORD_KINDS[row.data.kind]) return json(res, 404, { error: "That's no longer in Recently deleted." });
      const { kind, id, rec } = row.data;
      if (await store.getItem(kind, id)) return json(res, 409, { error: "A record with the same identity exists again, so nothing was replaced." });
      const item = RECORD_CLEAN[kind](rec);
      if (!item) return json(res, 400, { error: "That record can't be restored" });
      item.createdAt = rec.createdAt || item.createdAt;
      item.hist = withHistory(rec, { ...item, restored: true }, { by: "you", note: "Restored from Recently deleted" }).map((h, i, a) => (i === a.length - 1 ? { ...h, f: ["restored"] } : h));
      await store.putItem(kind, id, item);
      await store.extDelete("bin", [key]);
      return json(res, 200, { ok: true, kind, item });
    }
    const im = path.match(/^\/api\/items\/([a-z]+)\/([\w-]{1,60})$/);
    if (im && ITEM_KINDS.includes(im[1])) {
      const [, kind, id] = im;
      // a connected Google calendar's events change at Google first (with its permission), then here
      if (kind === "event" && isGoogleEvent(id) && (method === "PUT" || method === "DELETE")) return connectApi.googleEvent(req, res, method, id);
      // a subscribed calendar's events are read-only here: they change only at their source
      if (kind === "event" && isFeedEvent(id) && (method === "PUT" || method === "DELETE")) return json(res, 409, { error: "This event comes from a subscribed calendar, so it's read-only here. Change it in that calendar." });
      if (method === "PUT") {
        const body = await readJson(req);
        const prev = await store.getItem(kind, id);
        // Optimistic concurrency: the page sends the version it last saw (_base). If what's stored is
        // newer (another device, a calendar sync), nothing is overwritten: 409 with the current record.
        const base = typeof body?._base === "string" ? body._base : null;
        if (base && prev?.updatedAt && prev.updatedAt > base) return json(res, 409, { error: "This changed somewhere else after you opened it, so your change wasn't applied.", conflict: true, current: prev });
        const item = ITEMS_CLEAN[kind]({ ...body, id, ...(RECORD_KINDS[kind] && prev ? { createdAt: prev.createdAt } : {}) });
        if (!item) return json(res, 400, { error: kind === "food" ? "A food needs a name and calories" : RECORD_KINDS[kind] ? `That ${RECORD_KINDS[kind].label.toLowerCase()} is missing something it needs` : "A name is required" });
        if (prev) item.createdAt = prev.createdAt || item.createdAt;
        if (kind === "food") item.uses = prev?.uses || { count: 0, lastUsedAt: null }; // counted by the server as you log
        // a rule only sees what arrives after you turn it on; turning it on (again) starts that clock, editing doesn't
        if (kind === "autorule") {
          if (item.on && (!prev?.on || prev?.paused)) { item.since = new Date(now ? now() : Date.now()).toISOString(); item.paused = undefined; }
          else if (!item.on) item.since = undefined;
          else item.since = prev?.since || item.since;
        }
        // every Ash HQ record keeps a short history of what changed (written here, so a page can't forge it)
        const at = now ? now() : Date.now();
        if (RECORD_KINDS[kind]) { item.updatedAt = stamp(prev?.updatedAt, at); item.hist = withHistory(prev, item, { by: HIST_BY.includes(body?._by) ? body._by : "you", at: new Date(at).toISOString() }); }
        // Sprint 10: written only if the record is still the version read above (checked with the row locked), so a
        // scheduled automation or a second device saving at the same moment can't be silently overwritten either way
        try {
          await store.putItems([{ kind, id, data: item, expect: prev ? (prev.updatedAt ?? "") : null }], { at });
        } catch (e) {
          if (e?.code !== "conflict") throw e;
          return json(res, 409, { error: "This changed somewhere else while you were saving, so your change wasn't applied.", conflict: true, current: await store.getItem(kind, id) });
        }
        // a new transaction, event or task is offered to your automation rules (as store.putItem does above)
        if (!prev && RULE_KINDS.has(kind)) rules.onItem(kind, item).catch((e) => console.error("[rules]", e.message));
        return json(res, 200, { ok: true, item });
      }
      if (method === "DELETE") {
        let bin = null;
        if (kind === "doc") { const prev = await store.getItem("doc", id); if (prev?.file) await docs.remove(prev.file); } // its file goes with it
        else if (RECORD_KINDS[kind]) bin = await toBin(kind, id); // recoverable for 30 days from Recently deleted
        await store.deleteItem(kind, id);
        return json(res, 200, { ok: true, ...(bin ? { bin } : {}) });
      }
    }
    if (path === "/api/food/search" && method === "GET") {
      const q = new URL(req.url, "http://x").searchParams.get("q") || "";
      if (!q.trim()) return json(res, 400, { error: "Type a food to search for" });
      const [found, foods] = await Promise.all([lookup.search(q.slice(0, 200)), store.listItems("food")]);
      return json(res, 200, { ...found, saved: matchFoods(foods, found.query.term, 6) });
    }
    if (path === "/api/lifts/read" && method === "POST") {
      const body = await readJson(req);
      const today = typeof body?.today === "string" && KEY_RE.test(body.today) ? body.today : (await ownerDay(store, now ? now() : Date.now())).key;
      const known = (Array.isArray(body?.known) ? body.known : []).filter((n) => typeof n === "string").slice(0, 80);
      try {
        return json(res, 200, { ok: true, ...(await liftReader.read(body?.photos, { today, known, unit: body?.unit === "kg" ? "kg" : "lb" })) });
      } catch (e) {
        if (e.status) return json(res, e.status, { error: e.message });
        throw e;
      }
    }
    if (path === "/api/food/estimate" && method === "POST") {
      const body = await readJson(req);
      try {
        return json(res, 200, { ok: true, food: await estimator.estimate(body?.text) });
      } catch (e) {
        if (e.status) return json(res, e.status, { error: e.message });
        throw e;
      }
    }
    /* ── Sprint 10: Ecosystem Bridge, the owner's side (settings, keys, checks, preview, sync now) ── */
    if (path === "/api/companion/devices" && method === "GET") return json(res, 200, { devices: await companion.list() });
    if (path === "/api/companion/devices" && method === "POST") {
      if (!recent(req, res)) return;
      const body = await readJson(req);
      try {
        const d = await companion.create(body?.name, body?.scopes);
        await secLog("companion.key.issued", { id: d.id, scopes: d.scopes.join(", ") }, req); // never the key
        res.setHeader("cache-control", "no-store");
        return json(res, 200, { ok: true, ...d, note: "Shown once. Ash HQ keeps only a fingerprint." });
      } catch (e) { return json(res, e.status || 400, { error: e.message }); }
    }
    const cd = path.match(/^\/api\/companion\/devices\/([a-f0-9]{12})$/);
    if (cd && method === "DELETE") {
      const ok = await companion.revoke(cd[1]);
      if (ok) await secLog("companion.key.revoked", { id: cd[1] }, req);
      return json(res, ok ? 200 : 404, ok ? { ok: true } : { error: "No such device" });
    }
    if (path === "/api/ecosystem" && method === "GET") return json(res, 200, await eco.overview());
    const ep = path.match(/^\/api\/ecosystem\/peers\/(specular-hq|entertainment-os)(\/key|\/check|\/preview|\/verify|\/reset|\/signing|\/push-preview)?$/);
    if (ep) {
      const [, app, sub] = ep;
      if (!sub && method === "PUT") {
        const body = await readJson(req);
        const before = (await eco.getPeers())[app];
        // sharing more with another app, or pointing it at a new address, is a sensitive change: confirm it's you
        const widens = Object.keys(body?.share || {}).some((c) => body.share[c] === true && !before.share[c]) || (typeof body?.url === "string" && body.url.replace(/\/+$/, "") !== before.url) || (typeof body?.protocol === "string" && body.protocol !== before.protocol);
        if (widens && !recent(req, res)) return;
        try {
          const p = await eco.savePeer(app, { url: body?.url, receive: body?.receive, share: body?.share, paused: body?.paused, keepDays: body?.keepDays, protocol: typeof body?.protocol === "string" ? body.protocol : undefined });
          if (widens) await secLog("ecosystem.share.changed", { app, share: Object.keys(p.share).join(", ") || "nothing", url: p.url ? new URL(p.url).host : null }, req);
          return json(res, 200, { ok: true, peer: p });
        } catch (e) { return json(res, e.status || 400, { error: e.message }); }
      }
      if (!sub && method === "DELETE") {
        if (!recent(req, res)) return;
        const body = await readJson(req).catch(() => ({}));
        const r = await eco.disconnect(app, { deleteData: body?.deleteData === true });
        await secLog("ecosystem.disconnected", { app, deletedData: body?.deleteData === true, removed: r.removed, keysRevoked: r.revoked }, req);
        return json(res, 200, { ok: true, ...r });
      }
      if (sub === "/key" && method === "POST") {
        if (!recent(req, res)) return;
        const body = await readJson(req);
        try { const p = await eco.saveInboundKey(app, body?.key); await secLog("ecosystem.key.received", { app }, req); return json(res, 200, { ok: true, peer: p }); }
        catch (e) { return json(res, e.status || 400, { error: e.message }); }
      }
      if (sub === "/check" && method === "POST") {
        try { return json(res, 200, await eco.check(app)); } catch (e) { return json(res, 200, { ok: false, why: e.message, code: e.code || "error" }); }
      }
      if (sub === "/preview" && method === "GET") return json(res, 200, { app, categories: await eco.preview(app) });
      // Sprint 12: Specular's provisional contract: the signing secret it uses to send to Ash HQ, and the push preview
      if (sub === "/signing" && method === "POST") {
        if (!recent(req, res)) return;
        try { const k = await eco.issueSigning(app); await secLog("ecosystem.signing.issued", { app, keyId: k.keyId }, req); res.setHeader("cache-control", "no-store"); return json(res, 200, { ok: true, ...k, note: "Shown once. Enter it in Specular's Ecosystem settings for Ash HQ." }); }
        catch (e) { return json(res, e.status || 400, { error: e.message }); }
      }
      if (sub === "/signing" && method === "DELETE") { const ok = await eco.revokeSigning(app); if (ok) await secLog("ecosystem.signing.revoked", { app }, req); return json(res, 200, { ok }); }
      if (sub === "/push-preview" && method === "GET") return json(res, 200, await eco.pushPreview(app));
      // Sprint 12: receive again from a snapshot (a sync part-way through stops writing)
      if (sub === "/reset" && method === "POST") { const p = await eco.resetSync(app); await secLog("ecosystem.sync.reset", { app }, req); return json(res, 200, { ok: true, peer: p }); }
      // Sprint 11: the step-by-step contract check (reads only; the result is kept and shown on the Ecosystem page)
      if (sub === "/verify" && method === "POST") {
        try { return json(res, 200, await eco.verify(app)); } catch (e) { return json(res, 400, { error: e.message }); }
      }
    }
    if (path === "/api/ecosystem/keys" && method === "POST") {
      if (!recent(req, res)) return;
      const body = await readJson(req);
      if (!["specular-hq", "entertainment-os"].includes(body?.app)) return json(res, 400, { error: "Which app is this key for?" });
      let k;
      try { k = await eco.issueKey(body.app, { rotateOf: typeof body?.rotate === "string" ? body.rotate : null }); }
      catch (e) { return json(res, e.status || 400, { error: e.message }); }
      await secLog(body?.rotate ? "ecosystem.key.rotated" : "ecosystem.key.issued", { app: body.app, id: k.id }, req); // never the key itself
      res.setHeader("cache-control", "no-store");
      return json(res, 200, { ok: true, ...k, note: "Shown once. Give it to the other app; Ash HQ keeps only a fingerprint." });
    }
    const ek = path.match(/^\/api\/ecosystem\/keys\/([a-f0-9]{12})$/);
    if (ek && method === "DELETE") {
      const ok = await eco.revokeKey(ek[1]);
      if (ok) await secLog("ecosystem.key.revoked", { id: ek[1] }, req);
      return json(res, ok ? 200 : 404, ok ? { ok: true } : { error: "No such key" });
    }
    if (path === "/api/ecosystem/sync" && method === "POST") return json(res, 200, await jobs.run("ecosystem", { trigger: "manual" }));

    /* ── Sprint 09: background automation (status, history, run now / dry run, apply after review, undo) ── */
    if (path === "/api/automation" && method === "GET") {
      return json(res, 200, { ...(await jobs.status()), summary: (await store.getMeta("autopilot.summary")) || null });
    }
    if (path === "/api/automation/history" && method === "GET") {
      const q = new URL(req.url, "http://x").searchParams;
      return json(res, 200, await jobs.history({ job: q.get("job") || undefined, cursor: q.get("cursor") || undefined, limit: Number(q.get("limit")) || 50 }));
    }
    if (path === "/api/automation/run" && method === "POST") {
      const body = await readJson(req);
      if (!jobs.defs.has(String(body?.job || ""))) return json(res, 404, { error: "No such job" });
      return json(res, 200, await jobs.run(body.job, { trigger: "manual", dry: body.dry === true }));
    }
    if (path === "/api/automation/proposals" && method === "GET") {
      // what Autopilot sees on the server, including bookings found in the Inbox (which the page can't read itself)
      const { props } = await serverProposals({ store, mail, at: now ? now() : Date.now() });
      return json(res, 200, { proposals: props, mailBookings: props.filter((p) => p.det === "bookings") });
    }
    if (path === "/api/automation/apply" && method === "POST") {
      // a change you reviewed and approved: applied with its history entry in one transaction
      const body = await readJson(req);
      const det = String(body?.det || "");
      const { props } = await serverProposals({ store, mail, at: now ? now() : Date.now() });
      const prop = props.find((p) => p.key === body?.key && p.det === det);
      let ops;
      if (det === "dupes" && prop && Array.isArray(body?.ops)) {
        // a duplicate pair you chose in the sheet: only pairs this suggestion lists, only the "copy of" mark
        const pairs = new Set(prop.key.slice(6).split(","));
        ops = body.ops.filter((o) => o?.kind === "txn" && typeof o.id === "string" && typeof o.set?.dupOf === "string" && Object.keys(o.set).length === 1 && pairs.has(`${o.set.dupOf}~${o.id}`));
        if (!ops.length) return json(res, 409, { error: "That pair isn't a current suggestion." });
      } else {
        if (!prop?.ops?.length) return json(res, 409, { error: "That suggestion has changed or gone; look again." });
        const pick = Array.isArray(body?.pick) ? new Set(body.pick.map(Number)) : null;
        ops = prop.ops.filter((_, i) => !pick || pick.has(i));
      }
      // conflict-safe approval (Sprint 10): the revisions you reviewed (revs: "kind:id" → updatedAt, sent by the page)
      // are what the write is checked against; a record that moved since you looked is left alone and reported
      const seen = new Map();
      const revs = body?.revs && typeof body.revs === "object" ? body.revs : {};
      for (const o of ops) { const k = `${o.kind}:${o.id}`; const v = typeof revs[k] === "string" ? revs[k] : null; if (v !== null) seen.set(k, v); }
      const r = await applyOps({ store, det, ops, title: prop.title, at: now ? now() : Date.now(), applied: appliedKeys(await store.listItems("autolog")), seen });
      return json(res, 200, { ok: true, log: r.log, logs: r.logs || (r.log ? [r.log] : []), items: r.items, skipped: r.skipped.filter((x) => !x.conflict).map((x) => ({ id: x.op.id, why: x.why })), conflicts: r.conflicts.map((x) => ({ id: x.op.id, kind: x.op.kind, why: x.why })) });
    }
    if (path === "/api/automation/undo" && method === "POST") {
      const body = await readJson(req);
      const r = await undoLog({ store, id: String(body?.id || ""), at: now ? now() : Date.now() });
      if (r.error === "not-found") return json(res, 404, { error: "No such change" });
      if (r.error === "already-undone") return json(res, 409, { error: "Already undone", log: r.log });
      if (r.error === "conflict") return json(res, 409, { error: "Something changed while undoing (an edit or another undo), so nothing was changed. Look again and retry.", conflict: true, conflicts: r.conflicts });
      return json(res, 200, { ok: true, log: r.log, items: r.items, restored: r.restored });
    }
    if (path === "/api/hq" && method === "PUT") {
      // Ash HQ settings: departments, overview widgets, time categories, prompts, areas, budgets, privacy…
      // (never a reference to a sample record: those only exist on a page exploring sample data)
      const hq = cleanHQ(withoutSamples(cleanHQ(await readJson(req))));
      const prev = cleanHQ((await store.getMeta("hq")) || {});
      const widened = exposureWidened(prev, hq);
      // letting more out (off-site copies, Ask Ash's categories) is a sensitive change: confirm it's you first
      if (widened.length && !recent(req, res)) return;
      await store.setMeta("hq", hq);
      for (const w of [...widened, ...exposureNarrowed(prev, hq)]) await secLog("privacy.changed", w, req);
      return json(res, 200, { ok: true, hq });
    }
    if (path === "/api/plan" && method === "PUT") {
      const body = await readJson(req);
      const plan = body === null || body?.days === null ? null : cleanPlan(body);
      if (body !== null && body?.days !== null && !plan) return json(res, 400, { error: "Send { days: { mon: 'strength', … } }" });
      await store.setMeta("trainingPlan", plan);
      return json(res, 200, { ok: true, plan });
    }
    if (path === "/api/grooming" && method === "PUT") {
      const body = await readJson(req);
      const routine = body === null ? null : cleanRoutine(body);
      if (body !== null && !routine) return json(res, 400, { error: "Send { items: [...] }" });
      // A page loaded before an update would save an older routine over the newer one (and drop its new steps).
      const stored = await store.getMeta("grooming");
      if (routine && stored && (stored.v || 1) > routine.v) return json(res, 409, { error: "Ash HQ was updated since this page loaded. Reload the page, then make this change again.", reload: true });
      await store.setMeta("grooming", routine);
      return json(res, 200, { ok: true, grooming: routine });
    }
    if (path === "/api/achievement-tiers" && method === "PUT") {
      const body = await readJson(req);
      const bad = DEFAULT_CATALOG.find((def) => Array.isArray(body?.[def.id]) && !cleanTiers({ [def.id]: body[def.id] }));
      if (bad) return json(res, 400, { error: `${bad.name}: ${bad.tiers.length} thresholds, each bigger than the last` });
      const out = cleanTiers(body) || {};
      await store.setMeta("achievementTiers", out);
      return json(res, 200, { ok: true, tiers: out });
    }
    if (path === "/api/achievements/ledger" && method === "POST") {
      const body = await readJson(req);
      const ids = (list) => (Array.isArray(list) ? list : []).filter((id) => typeof id === "string" && /^[\w-]{1,50}$/.test(id)).slice(0, 500);
      const ledger = (await store.getMeta("achievementLedger")) || { initializedAt: null, entries: {} };
      const at = new Date().toISOString();
      // First run: whatever your history already unlocked is recorded as historical,
      // so the page can mention it once instead of celebrating each badge.
      if (Array.isArray(body?.init) && !ledger.initializedAt) {
        ledger.initializedAt = at;
        for (const id of ids(body.init)) ledger.entries[id] = { ...(ledger.entries[id] || {}), historical: true, at };
      }
      for (const id of ids(body?.ack)) ledger.entries[id] = { ...(ledger.entries[id] || { at }), ackAt: at };
      await store.setMeta("achievementLedger", ledger);
      return json(res, 200, { ok: true, ledger });
    }
    if (path === "/api/days" && method === "DELETE") {
      if (!recent(req, res)) return;
      await secLog("data.erased", { what: "every day" }, req);
      await backups.take("Before erasing every day", { kind: "safety" });
      await store.replaceDays({});
      return json(res, 200, { ok: true });
    }
    if (path === "/api/goals" && method === "PUT") {
      const goals = cleanGoals(keepSupplements(await readJson(req), await store.getMeta("goals")));
      await store.setMeta("goals", goals);
      soon();
      return json(res, 200, { ok: true, goals });
    }
    if (path === "/api/import" && method === "POST") {
      if (!recent(req, res)) return;
      let body = await readJson(req);
      // a sealed export: opened here with the passphrase you type (never stored)
      if (isSealedExport(body?.sealed)) {
        try { body = openSealedExport(body.sealed, body.passphrase); } catch (e) { return json(res, e.status || 400, { error: e.message }); }
      }
      if (!isExport(body)) return json(res, 400, { error: "Not an Ash Health export" });
      const r = await importDoc(body, "Before importing a file");
      await secLog("data.imported", { days: r.days, items: r.items, partial: r.partial }, req);
      notifier.event("restored", { from: "an imported file", ...r });
      soon();
      return json(res, 200, { ok: true, ...r });
    }
    if (path === "/api/review" && method === "GET") {
      return json(res, 200, { items: reviewItems((await store.getAll()).days) });
    }
    if (path === "/api/review" && method === "POST") {
      const body = await readJson(req);
      await backups.take("Before sorting older entries", { kind: "safety" });
      const { days } = await store.getAll();
      let done = 0;
      for (const [list, keep] of [[body?.keep, true], [body?.reject, false]]) {
        for (const key of Array.isArray(list) ? list : []) {
          if (!KEY_RE.test(key) || !days[key]) continue;
          await store.putDay(key, applyReview(days[key], keep));
          done += 1;
        }
      }
      return json(res, 200, { ok: true, done, items: reviewItems((await store.getAll()).days) });
    }
    return json(res, 404, { error: "Not found" });
  }

  async function notifyApi(req, res, method, path) {
    const ids = (b) => (b?.ids === "all" || b?.ids === "read" ? b.ids : Array.isArray(b?.ids) ? b.ids.map(String).slice(0, 300) : []);
    if (path === "/api/notifications" && method === "GET") return json(res, 200, await notifier.list());
    if (path === "/api/notifications/read" && method === "POST") { await notifier.read(ids(await readJson(req))); return json(res, 200, await notifier.list()); }
    if (path === "/api/notifications/dismiss" && method === "POST") { await notifier.dismiss(ids(await readJson(req))); return json(res, 200, await notifier.list()); }
    if (path === "/api/notifications/snooze" && method === "POST") {
      const b = await readJson(req);
      const hours = Math.max(1, Math.min(24 * 14, Number(b?.hours) || 24));
      return json(res, 200, await notifier.snooze(ids(b), new Date((now ? now() : Date.now()) + hours * 3600_000).toISOString()));
    }
    if (path === "/api/notifications/history" && method === "GET") return json(res, 200, { items: await notifier.history(150) });
    if (path === "/api/notifications/check" && method === "POST") { await checkNotifications(); return json(res, 200, await notifier.list()); }
    if (path === "/api/notifications/settings" && method === "GET") {
      return json(res, 200, { settings: await notifier.settings(), categories: CATEGORIES, rules: RULES.map((r) => ({ id: r.id, category: r.category })), push: await notifier.pushInfo(), email: false });
    }
    if (path === "/api/notifications/settings" && method === "PUT") {
      const s = await notifier.saveSettings(await readJson(req));
      soon();
      return json(res, 200, { ok: true, settings: s });
    }
    if (path === "/api/push/subscribe" && method === "POST") {
      const n = await notifier.subscribe((await readJson(req))?.subscription, req.headers["user-agent"]);
      return json(res, 200, { ok: true, devices: n });
    }
    if (path === "/api/push/unsubscribe" && method === "POST") { await notifier.unsubscribe((await readJson(req))?.endpoint); return json(res, 200, { ok: true }); }
    if (path === "/api/push/test" && method === "POST") return json(res, 200, { ok: true, ...(await notifier.test()) });
    return json(res, 404, { error: "Not found" });
  }

  async function protectApi(req, res, method, path) {
    const sealerHealth = () => store.recSeal?.health?.unreadable || 0;
    if (path === "/api/protect" && method === "GET") return json(res, 200, await protect.status());
    if (path === "/api/protect/verify-latest" && method === "POST") return json(res, 200, { ...(await protect.verifyNewest()), status: await protect.status() });
    if (path === "/api/protect/integrity" && method === "POST") return json(res, 200, { ...(await protect.integrity({ full: true, sealerHealth })), status: await protect.status() });
    if (path === "/api/protect/rehearse" && method === "POST") return json(res, 200, { ...(await protect.rehearse({ sealerHealth })), status: await protect.status() });
    if (path === "/api/protect/recovery-kit" && method === "GET") {
      if (!recent(req, res)) return;
      const kit = await protect.kit();
      await secLog("recovery.kit", { kid: kit.kid }, req);
      res.writeHead(200, { ...HEADERS, "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "content-disposition": `attachment; filename="ash-hq-recovery-kit-${kit.kid}.txt"` });
      return res.end(kit.text);
    }
    if (path === "/api/protect/recovery-kit/saved" && method === "POST") { await protect.markKitSaved(); return json(res, 200, { ok: true, status: await protect.status() }); }
    if (path === "/api/protect/recovery-key/rotate" && method === "POST") {
      if (!recent(req, res)) return;
      const k = await protect.rotateKey();
      await secLog("recovery.rotated", { kid: k.kid }, req);
      return json(res, 200, { ok: true, kid: k.kid, status: await protect.status() });
    }
    return json(res, 404, { error: "Not found" });
  }

  async function backupApi(req, res, method, path) {
    if (path === "/api/backups" && method === "GET") return json(res, 200, await backups.status());
    if (path === "/api/backups" && method === "POST") {
      const r = await backups.take("Backed up by you", { kind: "manual" });
      return json(res, 200, { ok: true, ...r, status: await backups.status() });
    }
    if (path === "/api/backups/settings" && method === "PUT") {
      const body = await readJson(req);
      let status;
      if (body?.everyHours !== undefined) status = await backups.setEvery(Number(body.everyHours));
      if (body?.budgetMB !== undefined) { try { status = await backups.setBudget(Number(body.budgetMB)); } catch (e) { return json(res, e.status || 500, { error: e.message }); } }
      return json(res, 200, { ok: true, status: status || await backups.status() });
    }
    const bm = path.match(/^\/api\/backups\/(bk_[a-z0-9]{1,40})\/(restore|download|verify|download-sealed|preview)$/);
    if (bm && bm[2] === "verify" && method === "GET") {
      const r = await backups.verify(bm[1]);
      await protect.record({ kind: "verify", ok: !!r.ok, snapshotId: bm[1], label: r.ok ? "You checked a backup: it restores cleanly" : "A backup you checked failed verification", detail: { checks: (r.checks || []).map((c) => ({ name: c.name, ok: c.ok })) } });
      return json(res, 200, r);
    }
    if (bm && bm[2] === "preview" && method === "POST") {
      const b = await readJson(req);
      try { return json(res, 200, await backups.preview(bm[1], { mode: b?.mode === "replace" ? "replace" : "keep-newer" })); } catch (e) { return json(res, e.status || 500, { error: e.message }); }
    }
    if (bm && bm[2] === "download-sealed" && method === "POST") {
      if (!recent(req, res)) return;
      const b = await readJson(req);
      const problem = passwordProblem(b?.passphrase);
      if (problem) return json(res, 400, { error: problem.replace("password", "passphrase") });
      let found;
      try { found = await backups.load(bm[1]); } catch (e) { return json(res, e.status || 500, { error: e.message }); }
      if (!found) return json(res, 404, { error: "That backup no longer exists" });
      await secLog("export.sealed", { what: "backup", id: bm[1] }, req);
      const name = `ash-hq-sealed-backup-${found.info.createdAt.slice(0, 16).replace(/[:T]/g, "-")}.json`;
      res.writeHead(200, { ...HEADERS, "content-type": "application/json", "cache-control": "no-store", "content-disposition": `attachment; filename="${name}"` });
      return res.end(JSON.stringify(sealExport(toExport(found.payload, found.info.createdAt), b.passphrase)));
    }
    if (bm && bm[2] === "restore" && method === "POST") {
      // A restore never happens by accident: it needs the typed word for its mode, a recent sign-in,
      // and the present is backed up first (the restore refuses if that safety copy can't be made).
      const b = await readJson(req);
      const mode = b?.mode === "keep-newer" ? "keep-newer" : "replace";
      const word = mode === "replace" ? "REPLACE" : "RESTORE";
      if (String(b?.confirm || "") !== word) return json(res, 400, { error: `Type ${word} to confirm this restore`, needsConfirm: word });
      if (!recent(req, res)) return;
      let r;
      try { r = await backups.restore(bm[1], { mode }); } catch (e) {
        await protect.record({ kind: "restore", ok: false, snapshotId: bm[1], label: `A restore didn't happen: ${String(e.message).slice(0, 120)}`, alert: false });
        return json(res, e.status || 500, { error: e.message });
      }
      await protect.record({ kind: "restore", ok: true, snapshotId: bm[1], label: mode === "replace" ? "You rolled back to a backup" : "You restored a backup, keeping newer work", detail: { mode, undo: r.undo?.id || null, counts: r.counts || null } });
      await secLog("backup.restored", { id: bm[1], mode, undo: r.undo?.id || null }, req);
      // A backup from before grooming version 2 is brought up to date (the restore itself has already succeeded).
      await upgradeGrooming(store).catch((e) => console.warn(`[grooming] Upgrade after a restore didn't run: ${String(e.message).slice(0, 120)}`));
      // What's held in memory follows the restored data.
      cfg.prefs = { ...DEFAULT_PREFS, ...((await store.getMeta("prefs")) || {}) };
      setWeekStart(cfg.prefs.weekStart);
      setAppleSleep(cfg.prefs.appleSleep === true);
      return json(res, 200, { ok: true, ...r });
    }
    if (bm && bm[2] === "download" && method === "GET") {
      if (!recent(req, res)) return;
      let found;
      try { found = await backups.load(bm[1]); } catch (e) { return json(res, e.status || 500, { error: e.message }); }
      if (!found) return json(res, 404, { error: "That backup no longer exists" });
      await secLog("export.backup", { id: bm[1] }, req);
      const name = `ash-health-backup-${found.info.createdAt.slice(0, 16).replace(/[:T]/g, "-")}.json`;
      res.writeHead(200, { ...HEADERS, "content-type": "application/json", "cache-control": "no-store", "content-disposition": `attachment; filename="${name}"` });
      return res.end(JSON.stringify(toExport(found.payload, found.info.createdAt)));
    }
    return json(res, 404, { error: "Not found" });
  }

  /** What Settings shows about lookup keys: never the key itself. */
  function foodView() {
    const one = (k) => {
      const v = cfg.food[k] || foodEnv[k] || "";
      return { set: !!v, source: cfg.food[k] ? "settings" : foodEnv[k] ? "railway" : "none", preview: v ? (v.length > 12 ? `${v.slice(0, 4)}…${v.slice(-4)}` : "••••") : null };
    };
    const k = foodKeys();
    return {
      usda: one("usdaKey"), anthropic: one("anthropicKey"), fatsecretId: one("fatsecretId"), fatsecretSecret: one("fatsecretSecret"),
      model: k.anthropicModel, models: AI_MODELS, offEnabled: k.offEnabled, usdaSignup: USDA_SIGNUP,
    };
  }

  /** The two example recipes, once — never again after you delete them, and not on top of restored ones. */
  async function seedRecipes() {
    if (await store.getMeta("recipesSeeded")) return;
    if (!(await store.listItems("recipe")).length) for (const r of EXAMPLE_RECIPES) await store.putItem("recipe", r.id, cleanRecipe(r));
    await store.setMeta("recipesSeeded", true);
  }

  /** Your grooming products, once — never again after you delete them, and not on top of restored ones. */
  async function seedProducts() {
    if (await store.getMeta("productsSeeded")) return;
    if (!(await store.listItems("product")).length) {
      for (const p of DEFAULT_PRODUCTS) await store.putItem("product", p.id, cleanProduct({ ...p, example: true }));
      await store.setMeta("productsSeeded", PRODUCTS_V); // the current list: nothing to upgrade
    } else await store.setMeta("productsSeeded", true);
  }

  /** Calendar subscriptions. The address goes in once and never comes back out. */
  async function feedApi(req, res, method, path) {
    const fail = (e) => json(res, e.status || 500, { error: e.status ? e.message : "Something went wrong with that calendar" });
    try {
      if (path === "/api/calfeeds" && method === "GET") return json(res, 200, { feeds: await feeds.list() });
      if (path === "/api/calfeeds" && method === "POST") {
        const body = await readJson(req);
        const r = await feeds.add({ name: body?.name, url: body?.url, color: body?.color, private: body?.private === true });
        return json(res, 200, { ok: true, ...r });
      }
      const fm = path.match(/^\/api\/calfeeds\/([a-z0-9]{6})(\/refresh)?$/);
      if (fm && fm[2] && method === "POST") return json(res, 200, { ok: true, results: await feeds.refresh({ id: fm[1] }), feeds: await feeds.list() });
      if (fm && !fm[2] && method === "PUT") return json(res, 200, { ok: true, feed: await feeds.update(fm[1], (await readJson(req)) || {}) });
      if (fm && !fm[2] && method === "DELETE") return json(res, 200, { ok: true, ...(await feeds.remove(fm[1])) });
      if (path === "/api/calfeeds/refresh" && method === "POST") return json(res, 200, { ok: true, results: await feeds.refresh(), feeds: await feeds.list() });
      return json(res, 404, { error: "Not found" });
    } catch (e) { return fail(e); }
  }

  async function loadLibrary() {
    const lists = await Promise.all(ITEM_KINDS.map((k) => store.listItems(k)));
    return Object.fromEntries(ITEM_KINDS.map((k, i) => [`${k}s`, lists[i]]));
  }

  /** Each newly logged entry that came from a saved food counts as a use (recent / frequent). */
  async function countUses(before = [], after = []) {
    const had = new Set((before || []).map((e) => e.id));
    const added = {};
    for (const e of after || []) if (e.foodId && !had.has(e.id)) added[e.foodId] = (added[e.foodId] || 0) + 1;
    const at = new Date().toISOString();
    for (const [id, n] of Object.entries(added)) {
      const f = await store.getItem("food", id);
      if (!f) continue;
      f.uses = { count: (f.uses?.count || 0) + n, lastUsedAt: at };
      await store.putItem("food", id, f);
    }
  }

  /** A running tally of every metric and workout field the phone has sent. */
  async function recordSeen(report) {
    const seen = (await store.getMeta("fieldsSeen")) || { metrics: {}, workoutFields: {} };
    const at = new Date().toISOString();
    for (const [kind, accepted] of [[report.accepted, true], [report.ignored, false]]) {
      for (const [name, n] of Object.entries(kind)) {
        const m = seen.metrics[name] || { samples: 0 };
        seen.metrics[name] = { samples: m.samples + n, accepted, lastSeen: at };
      }
    }
    for (const [f, n] of Object.entries(report.workoutFields)) seen.workoutFields[f] = (seen.workoutFields[f] || 0) + n;
    seen.workouts = (seen.workouts || 0) + report.workouts;
    await store.setMeta("fieldsSeen", seen);
  }

  async function settingsApi(req, res, method, path) {
    const view = (t) => ({
      id: t.id, name: t.name, preview: t.token ? `${t.token.slice(0, 4)}…${t.token.slice(-4)}` : "can't be read (key changed): make a new one", unreadable: !t.token,
      createdAt: t.createdAt, lastUsedAt: t.lastUsedAt ?? null, lastSync: t.lastSync ?? null,
    });
    const findToken = (id) => cfg.tokens.find((t) => t.id === id);
    const cleanName = (n) => String(n ?? "").trim().slice(0, 60) || "Upload token";

    if (path === "/api/settings" && method === "GET") {
      return json(res, 200, {
        tokens: cfg.tokens.map(view),
        envToken: !!ingestToken,
        password: { set: hasPassword(), source: cfg.auth?.hash ? "settings" : password ? "railway" : "none", updatedAt: cfg.auth?.updatedAt ?? null },
        prefs: cfg.prefs,
        storage: store.kind,
        open: isOpen(),
        fieldsSeen: (await store.getMeta("fieldsSeen")) || null,
        food: foodView(),
        backups: await backups.status(),
        protect: await protect.status().then(({ backups: _b, ...rest }) => rest).catch(() => null), // Data protection: runs, off-site, rehearsal, key id (no contents)
        backupLinks: cfg.backupLinks.map(view),
        storageWhere: storage.where,
      });
    }
    if (path === "/api/food-apis" && method === "PUT") {
      const body = await readJson(req);
      const next = { ...cfg.food };
      for (const k of FOOD_KEYS) {
        if (!(k in (body || {}))) continue;
        const v = String(body[k] ?? "").trim();
        if (v.length > 300 || /\s/.test(v)) return json(res, 400, { error: "That doesn't look like a key" });
        if (v) next[k] = v; else delete next[k];
      }
      if (body && "anthropicModel" in body) {
        if (!AI_MODELS.some((m) => m.id === body.anthropicModel)) return json(res, 400, { error: "Unknown model" });
        next.anthropicModel = body.anthropicModel;
      }
      if (body && typeof body.offEnabled === "boolean") next.offEnabled = body.offEnabled;
      cfg.food = next;
      await saveFood();
      return json(res, 200, { ok: true, food: foodView() });
    }
    if (path === "/api/food-apis/test" && method === "POST") {
      const provider = (await readJson(req))?.provider;
      if (provider === "anthropic") return json(res, 200, await estimator.test());
      if (!["usda", "fatsecret", "off"].includes(provider)) return json(res, 400, { error: "Unknown provider" });
      const r = await lookup.search("banana", { fresh: true, only: provider });
      const status = r.providers[provider];
      if (!status) return json(res, 200, { ok: false, message: "Not set up yet" });
      const note = r.notes.find(Boolean)?.message;
      return json(res, 200, status === "ok"
        ? { ok: true, message: `Working — ${r.results.length} result${r.results.length === 1 ? "" : "s"} for “banana”` }
        : { ok: false, message: note || "Didn't answer" });
    }
    if (path === "/api/prefs" && method === "PUT") {
      const next = cleanPrefs(await readJson(req), cfg.prefs);
      cfg.prefs = next;
      setWeekStart(next.weekStart);
      setAppleSleep(next.appleSleep === true);
      await store.setMeta("prefs", next);
      return json(res, 200, { ok: true, prefs: next });
    }
    if (path === "/api/backup-links" && method === "POST") {
      if (!recent(req, res)) return;
      const body = await readJson(req);
      if (cfg.backupLinks.length >= 5) return json(res, 400, { error: "Five backup links is the limit — delete one first" });
      const l = { id: randomUUID(), name: String(body?.name ?? "").trim().slice(0, 60) || "iCloud Drive", token: newToken(), createdAt: new Date().toISOString() };
      cfg.backupLinks.push(l);
      await saveLinks();
      notifier.event("backup-link-created", { id: l.id, name: l.name });
      await secLog("backuplink.created", { name: l.name }, req);
      return json(res, 200, { ok: true, ...view(l), token: l.token });
    }
    const lm = path.match(/^\/api\/backup-links\/([\w-]+)$/);
    if (lm) {
      const l = cfg.backupLinks.find((x) => x.id === lm[1]);
      if (!l) return json(res, 404, { error: "No such backup link" });
      if (method === "GET") {
        if (!recent(req, res)) return;
        await secLog("backuplink.revealed", { name: l.name }, req);
        return json(res, 200, { ...view(l), token: l.token });
      }
      if (method === "DELETE") {
        cfg.backupLinks = cfg.backupLinks.filter((x) => x !== l);
        await saveLinks();
        await secLog("backuplink.deleted", { name: l.name }, req);
        return json(res, 200, { ok: true });
      }
    }
    if (path === "/api/tokens" && method === "POST") {
      if (!recent(req, res)) return;
      const body = await readJson(req);
      if (cfg.tokens.length >= 20) return json(res, 400, { error: "That's plenty of tokens — delete one first" });
      const t = { id: randomUUID(), name: cleanName(body?.name), token: newToken(), createdAt: new Date().toISOString() };
      cfg.tokens.push(t);
      await saveTokens();
      notifier.event("token-created", { id: t.id, name: t.name });
      await secLog("token.created", { name: t.name }, req);
      return json(res, 200, { ok: true, ...view(t), token: t.token });
    }
    const tm = path.match(/^\/api\/tokens\/([\w-]+)(\/rotate)?$/);
    if (tm) {
      const t = findToken(tm[1]);
      if (!t) return json(res, 404, { error: "No such token" });
      if (tm[2] && method === "POST") {
        if (!recent(req, res)) return;
        await secLog("token.rotated", { name: t.name }, req);
        t.token = newToken();
        t.createdAt = new Date().toISOString();
        t.lastUsedAt = null;
        t.lastSync = null;
        await saveTokens();
        return json(res, 200, { ok: true, ...view(t), token: t.token });
      }
      if (!tm[2] && method === "GET") {
        if (!recent(req, res)) return;
        await secLog("token.revealed", { name: t.name }, req);
        return json(res, 200, { ...view(t), token: t.token });
      }
      if (!tm[2] && method === "PUT") {
        t.name = cleanName((await readJson(req))?.name);
        await saveTokens();
        return json(res, 200, { ok: true, ...view(t) });
      }
      if (!tm[2] && method === "DELETE") {
        cfg.tokens = cfg.tokens.filter((x) => x !== t);
        await saveTokens();
        notifier.event("token-deleted", { id: t.id, name: t.name });
        await secLog("token.deleted", { name: t.name }, req);
        return json(res, 200, { ok: true });
      }
    }
    if (path === "/api/password" && method === "PUT") {
      const ip = clientIp(req);
      if (pwLimit.blocked(ip)) return json(res, 429, { error: "Too many tries. Wait a minute." });
      const body = await readJson(req);
      if (hasPassword() && !checkPassword(body?.current)) {
        pwLimit.fail(ip);
        await secLog("password.fail", {}, req);
        return json(res, 403, { error: "Current password is wrong" });
      }
      const next = String(body?.next ?? "");
      const problem = passwordProblem(next);
      if (problem) return json(res, 400, { error: problem });
      await saveAuth({ ...hashPassword(next), epoch: epoch() + 1, updatedAt: new Date().toISOString() });
      // Every other device is signed out; this one keeps going with a new cookie.
      await core.revokeAll({ except: req.ashWho.s?.id, by: "password change" });
      await core.closeLegacy();
      if (req.ashWho.s) res.setHeader("set-cookie", authCookie(req, await core.rotate(req.ashWho.s), req.ashWho.s));
      await secLog("password.changed", {}, req);
      notifier.event("password-changed");
      return json(res, 200, { ok: true });
    }
    return json(res, 404, { error: "Not found" });
  }

  /** Only the page itself, its stylesheet and its scripts — never the server's own files. */
  async function serveStatic(res, path, req = res.req) {
    const rel = path === "/" ? "index.html" : decodeURIComponent(path).replace(/^\/+/, "");
    // sw.js sits at the root so it can show push notifications for the whole site.
    const vendored = /^vendor\/ocr\/[\w.-]+\.(js|wasm|gz)$/.test(rel); // Sprint 12: the OCR engine, after sign-in like every other script
    const mapData = rel === "vendor/map/world-110m.json"; // Sprint 12: the world outline the map draws (public-domain Natural Earth, no personal data)
    const allowed = rel === "index.html" || rel === "sw.js" || /^(css\/[\w.-]+\.css|js\/(hq\/)?[\w.-]+\.js)$/.test(rel) || vendored || mapData || PUBLIC_FILES.test(`/${rel}`);
    const file = normalize(join(root, rel));
    if (!allowed || !file.startsWith(root + sep)) return send(res, 404, "Not found", "text/plain");
    try {
      const body = await readFile(file);
      const type = TYPES[extname(file)] ?? "application/octet-stream";
      // the vendored engine is large and only changes with a new version: cache it for a week (it holds no data)
      const cache = vendored || mapData ? "private, max-age=604800" : "no-cache";
      const base = vendored || rel === "index.html" ? HEADERS_WASM : HEADERS;
      if (/javascript|css|html|json/.test(type)) return sendMaybeGz(req, res, 200, { ...base, "content-type": type, "cache-control": cache }, body);
      res.writeHead(200, { ...base, "content-type": type, "cache-control": cache });
      return res.end(body);
    } catch {
      return send(res, 404, "Not found", "text/plain");
    }
  }

  const server = createServer((req, res) => {
    handle(req, res).catch((err) => {
      const status = err.status || 500;
      if (status >= 500) console.error("[web]", req.method, String(req.url || "").split("?")[0], err); // never the query: tokens can be in it
      if (!res.headersSent) json(res, status, { error: status >= 500 ? "Server error" : err.message });
      else res.end();
    });
  });
  const stopTimers = () => { clearTimeout(bootVerifyTimer); jobs?.stop(); backups.stop(); feeds.stop(); conns.stop(); clearInterval(notifyTimer); clearTimeout(soonTimer); clearTimeout(firstCheck); };
  server.on("close", stopTimers);
  // Sprint 12: a pending "last seen" and notifications still being written finish before the store closes
  server.shutdownHooks = [() => jobs.stop(), () => core.flushPending(), () => notifier.idle?.()];
  server.jobs = jobs;
  /**
   * Stop cleanly (Railway restarts, tests): no new scheduled work, wait a bounded time for work already running
   * (a notification check, background jobs), stop accepting requests, then flush and close the store so nothing
   * queued for writing is lost or written after the store's folder is gone.
   */
  server.shutdown = async ({ timeoutMs = 8000 } = {}) => {
    stopTimers();
    const settle = Promise.allSettled([notifyRunning, bootVerify, ...(server.shutdownHooks || []).map((f) => f())]);
    await Promise.race([settle, new Promise((r) => setTimeout(r, timeoutMs).unref?.())]);
    if (server.listening) { const closed = new Promise((r) => server.close(() => r())); server.closeIdleConnections?.(); await Promise.race([closed, new Promise((r) => setTimeout(r, timeoutMs).unref?.())]); }
    await store.close?.();
  };
  server.backups = backups;
  server.notifier = notifier;
  server.conns = conns; // tests reach the stand-in accounts through this
  server.rekey = rekey;
  server.vault = vault;
  server.protect = protect;
  server.recordSeal = recordSeal; // tests run the record encryption through this
  server.checkNotifications = checkNotifications;
  return server;
}

/* ── helpers ───────────────────────────────────────────────────────────── */

/**
 * One-time move to per-source buckets (schema 2). Flat days go to "legacy",
 * where food and sleep are held out of every calculation until reviewed.
 * The two new fitness goals join the daily score.
 */
/** The start-up migrations (server/migrations.mjs); kept as an export for older callers. */
export async function migrate(store) { await runMigrations(store); }

function cleanPrefs(raw, base) {
  const next = { ...base };
  for (const [k, allowed] of Object.entries(PREFS)) {
    if (!(k in (raw || {}))) continue;
    const v = allowed.find((a) => String(a) === String(raw[k]));
    if (v !== undefined) next[k] = v;
  }
  return next;
}

/** Tier overrides: only valid lists (same length, each larger), only where they differ from the defaults. */
function cleanTiers(raw) {
  if (!raw || typeof raw !== "object") return null;
  const out = {};
  for (const def of DEFAULT_CATALOG) {
    const t = raw[def.id];
    if (!Array.isArray(t)) continue;
    const n = t.map(Number);
    const ok = n.length === def.tiers.length && n.every((v, i) => Number.isFinite(v) && v > 0 && (i === 0 || v > n[i - 1]));
    if (!ok) return null;
    if (n.some((v, i) => v !== def.tiers[i])) out[def.id] = n;
  }
  return out;
}

/**
 * Goals sent without a field that came later — the supplement list, the
 * profile, weekly goals (a page open from before, an older export) — keep
 * the saved value.
 */
function keepSupplements(raw, prev) {
  if (!raw || typeof raw !== "object" || !prev || typeof prev !== "object") return raw;
  const out = { ...raw };
  if (!Array.isArray(raw.supplements) && Array.isArray(prev.supplements)) out.supplements = prev.supplements;
  for (const k of PROFILE_KEYS) if (!(k in raw) && k in prev) out[k] = prev[k];
  if (!raw.exerciseGroups && prev.exerciseGroups) out.exerciseGroups = prev.exerciseGroups;
  if (!raw.weekly && prev.weekly) out.weekly = prev.weekly;
  if (!("hydration" in raw) && prev.hydration) out.hydration = prev.hydration;
  if (!("stepPlan" in raw) && prev.stepPlan) out.stepPlan = prev.stepPlan;
  if (!("reading" in raw) && prev.reading) out.reading = prev.reading;
  return out;
}

function cleanGoals(raw) {
  const out = { ...DEFAULT_GOALS };
  if (!raw || typeof raw !== "object") return out;
  for (const k of Object.keys(DEFAULT_GOALS)) {
    if (k === "tracked" || k === "supplements" || k === "exerciseGroups" || k === "weekly" || k === "hydration" || k === "stepPlan" || k === "reading" || PROFILE_KEYS.includes(k)) continue;
    if (typeof DEFAULT_GOALS[k] === "string") {
      if (typeof raw[k] === "string" && /^\d{2}:\d{2}$/.test(raw[k])) out[k] = raw[k];
      continue;
    }
    const v = Number(raw[k]);
    if (Number.isFinite(v) && v >= 0) out[k] = v;
  }
  if (Array.isArray(raw.tracked)) out.tracked = raw.tracked.filter((id) => GOAL_IDS.includes(id));
  out.supplements = cleanSupplements(raw.supplements);
  out.exerciseGroups = cleanExerciseGroups(raw.exerciseGroups);
  out.weekly = cleanWeeklyGoals(raw.weekly);
  out.hydration = cleanHydration(raw.hydration);
  out.stepPlan = cleanStepPlan(raw.stepPlan);
  out.reading = cleanReading(raw.reading);
  Object.assign(out, cleanProfile(raw));
  if (out.kcalLow > out.kcalHigh) [out.kcalLow, out.kcalHigh] = [out.kcalHigh, out.kcalLow];
  return out;
}

/** What a change to Ash HQ settings lets out that it didn't before (off-site groups, Ask Ash on, its categories). */
export function exposureWidened(prev, next) {
  const out = [];
  for (const [g, on] of Object.entries(next.privacy?.offsite || {})) if (on === true && prev.privacy?.offsite?.[g] !== true) out.push({ what: "off-site copy", group: g, now: "included" });
  if (next.ai?.on && !prev.ai?.on) out.push({ what: "Ask Ash", now: "on" });
  for (const [c, on] of Object.entries(next.ai?.allow || {})) if (on && !prev.ai?.allow?.[c]) out.push({ what: "Ask Ash category", group: c, now: "allowed" });
  if (next.mail?.ai?.on && !prev.mail?.ai?.on) out.push({ what: "AI email sorting", now: "on" });
  // Autopilot acting by itself is a new autonomous action: it needs you to confirm it's you, like widening what leaves
  const autoOf = (h) => new Set([...Object.entries(h.autopilot?.levels || {}).filter(([, v]) => v === "auto").map(([k]) => k), ...Object.keys(h.autopilot?.trust || {}).filter((k) => h.autopilot.trust[k] && !h.autopilot?.levels?.[k])]);
  const was = autoOf(prev);
  for (const d of autoOf(next)) if (!was.has(d)) out.push({ what: "Autopilot acting by itself", group: d, now: "on" });
  return out;
}
function exposureNarrowed(prev, next) {
  const out = [];
  for (const [g, on] of Object.entries(prev.privacy?.offsite || {})) if (on === true && next.privacy?.offsite?.[g] !== true) out.push({ what: "off-site copy", group: g, now: "left out" });
  if (prev.ai?.on && !next.ai?.on) out.push({ what: "Ask Ash", now: "off" });
  for (const [c, on] of Object.entries(prev.ai?.allow || {})) if (on && !next.ai?.allow?.[c]) out.push({ what: "Ask Ash category", group: c, now: "not allowed" });
  return out;
}

function bearer(req) {
  const m = String(req.headers.authorization || "").match(/^Bearer\s+(.+)$/i);
  return m ? m[1].trim() : null;
}


function readText(req, limit = MAX_BODY) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > limit) {
        reject(Object.assign(new Error("Body too large"), { status: 413 }));
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

async function readJson(req) {
  const text = await readText(req);
  try {
    return JSON.parse(text);
  } catch {
    throw Object.assign(new Error("Body isn't valid JSON"), { status: 400 });
  }
}

function send(res, status, body, type) {
  res.writeHead(status, { ...HEADERS, "content-type": type, "cache-control": "no-store" });
  res.end(body);
}
function json(res, status, obj) {
  send(res, status, JSON.stringify(obj), "application/json");
}
/* Sprint 09: compression, only where it pays and is safe. The state read is large (every record) and holds no
   credentials and nothing from the request, and the page's own scripts and styles hold no data; other answers
   stay uncompressed. */
const GZ_MIN = 8 * 1024;
const acceptsGzip = (req) => /\bgzip\b/.test(String(req.headers["accept-encoding"] || ""));
function sendMaybeGz(req, res, status, headers, body) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(String(body));
  if (buf.length < GZ_MIN || !acceptsGzip(req)) { res.writeHead(status, { ...headers, vary: "accept-encoding" }); return res.end(buf); }
  gzip(buf, { level: 6 }, (err, z) => {
    if (err) { res.writeHead(status, { ...headers, vary: "accept-encoding" }); return res.end(buf); }
    res.writeHead(status, { ...headers, "content-encoding": "gzip", vary: "accept-encoding" });
    res.end(z);
  });
}
function jsonGz(req, res, status, obj) {
  return sendMaybeGz(req, res, status, { ...HEADERS, "content-type": "application/json", "cache-control": "no-store" }, JSON.stringify(obj));
}
function redirect(res, to) {
  res.writeHead(303, { ...HEADERS, location: to });
  res.end();
}
