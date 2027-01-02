/* ──────────────────────────────────────────────────────────────────────────
   Routing, the log dialog, tooltips and chart sizing. Pages are pure
   functions of the context; everything here just decides when to draw.

   Achievements are evaluated once per draw from the same resolved days
   every chart reads, and that one result feeds Today's Next Unlock, the
   trophy room, the sidebar count, rewards and the unlock moment.
   ────────────────────────────────────────────────────────────────────────── */
import { ago, addDays, fmtDur, DEFAULT_GOALS, GOAL_IDS, todayKey, setDayStart, getDayStart, DEFAULT_DAY_START, setWeekStart, DEFAULT_WEEK_START } from "./metrics.js";
import { fetchState, api, readExport, seed, DEMO_PLAN, sampleGuard, setAuthLostHandler } from "./store.js";
import { PAGES, CHARTS, fmtDay, dayDetails, foodDay, holdsText, demoBanner, settingsGroupOf } from "./views.js";
import { esc } from "./charts.js";
import { beforeDraw, afterDraw, flash as popAfterDraw, initPointerLight, celebrate, pageTransition } from "./motion.js";
import { decorateHeads } from "./hud.js";
import { R, initHQ, rememberStamps, putRecord, stamps } from "./hq/registry.js";
import { keepUnsent, dropUnsent, pruneUnsent, purgeUnsent, discardUnsent, discardedAt, tabId, withLock, mayKeep, OUTBOX_PREF, DISCARD_KEY } from "./hq/outbox.js";
import { removeCopy as removeTravelCopy } from "./hq/travelready.js";
import { paintIx } from "./hq/ix.js";
import { rail, initShell } from "./hq/shell.js";
import { deptOf, ALIASES, DEPARTMENTS } from "./hq/depts.js";
import { soonPage, setPageNotices, setPageHints } from "./hq/kit.js";
import { pageHint } from "./hq/setupview.js";
import { KIND_IDS, KINDS, cleanHQ, stripPrivate, SENSITIVE_GROUPS, groupOf } from "./hq/records.js";
import { demoRecords } from "./hq/demo.js";
import "./hq/index.js";
import { resolveDay, cleanLift, applyDayBoundary, cleanManualWorkout, setAppleSleep } from "./sources.js";
import { workoutForm, manualStamp, newWorkoutId, workoutLine } from "./workoutlog.js";
import { evaluate, buildCatalog, unseenUnlocks, DEFAULT_CATALOG } from "./achievements.js";
import { badgeDetail, nextPanel, rewardForm, celebration } from "./trophies.js";
import { liftForm, liftTyped, liftDirty, liftWrites, lastTimeHtml } from "./strength.js";
import { cleanPlan, WEEKDAYS, copyLifts, lastTime, knownExercises } from "./training.js";
import { cleanMeal, cleanReward, cleanFood, newId } from "./library.js";
import { dayLabel } from "./diary.js";
import { dayFood } from "./nutrition.js";
import { initFoodSheet, openAdd, openEntry, openLogFood, openFood, openMeal, openMealLog, openPlaceholder, closeSheet } from "./foodsheet.js";
import { loadCopy, saveCopy, forgetCopy, measure } from "./recovery.js";
import { setThemePref, watchTheme } from "./theme.js";
import { readNotifyForm, keyBytes } from "./notifyview.js";
import { measureForm, photoForm, navyText, lastPhotoOf, photoSrc, ghostLabel, ALBUMS, photoUi, setPhotoUi } from "./bodyview.js";
import { projectionOut, fcValueText } from "./forecastview.js";
import { calcState, saveCalc, patchCalc, recipeForm, groceryForm, groceryText, totalsHtml } from "./recipeview.js";
import { cleanRecipe, cleanCombo, currentVersion, portionEntry, scaleIngredient, versionTotals } from "./recipes.js";
import { navyBodyFat } from "./profile.js";
import { cleanWeeklyGoals, weeklyFromForm } from "./weekgoals.js";
import { withSched, pauseItem, resumeItem, removeItem, moveItem, newItemId, currentSched, cleanProduct, isOffNow, cleanRoutine, addDays as gAdd, LOOK_FIELDS, UNLOCK_WINDOW } from "./grooming.js";
import { itemForm, productForm, skipForm, groomLeft, routineOf, groomDayOf, GROOM_BACK } from "./groomview.js";
import { hydrationOf, cleanHydration, toMl, parseVolume, convText, volText, VOL_UNITS } from "./hydration.js";
import { waterForm, lytesForm, readHydrationForm, hydPct, hydDayOf, HYD_BACK, syncCheckpointHints } from "./hydrationview.js";
import { withTargets, stepPlanOf, entryAt, cleanStepPlan, WEEKDAY_KEYS as STEP_WD } from "./steps.js";
import { readStepPlanForm, stepsPct, stepsDayOf, STEPS_BACK } from "./stepsview.js";
import { cleanReading, readingOf, cleanBook, timerMs, timerMinutes, timerText } from "./reading.js";
import { sessionForm, bookForm, readingPct, readDayOf, READ_BACK, loadTimer } from "./readingview.js";
import { readWeeklyGoals } from "./weekgoalview.js";
import { MEASURES } from "./sources.js";
import { newRecords } from "./liftstats.js";
import { DEFAULT_SUPPLEMENTS, cleanSupplements, currentSupps, pausedSupps, pauseSupp, resumeSupp, shownOn, dueOn, taken, checkoff, applyCheckoff, suppLabel, suppId } from "./supplements.js";

/*
 * state.raw  — days as stored: { manual, apple, legacy } buckets (sample days while demo is on)
 * state.days — the same days resolved by the source rules; what every chart reads
 * state.library — saved foods, meals and rewards (sample foods join while demo is on)
 * state.achievements — tier overrides, extra families, and the ledger of celebrated unlocks
 */
let state = {
  raw: {}, days: {}, goals: { ...DEFAULT_GOALS }, lastSync: null, prefs: {}, open: false, demo: false,
  library: { foods: [], meals: [], rewards: [] }, plan: null, savedPlan: null,
  achievements: { tiers: {}, catalog: [], ledger: { initializedAt: null, entries: {} } }, lookup: {},
};
// Apple Health's after-midnight data moves to the day it belongs to (the day starts at 3 AM by default).
const resolveAll = (raw) => { const r = applyDayBoundary(raw, getDayStart()); return Object.fromEntries(Object.entries(r).map(([k, v]) => [k, resolveDay(v, k)])); };
/* What Settings shows: tokens (masked), where the password comes from, storage. */
let settingsInfo = null;
/* Token values revealed with the eye button, this page load only. */
const revealed = {};

async function refresh() {
  // exploring sample data: guard writes from the start, so even this function's own (real use has begun, this
  // device's time zone) wait until you're back with your own data
  sampleGuard.on = exploring();
  const [s, st, notifs, notifySettings] = await Promise.all([
    fetchState(), api.settings(), api.notifications().catch(() => null), api.notifSettings().catch(() => null),
  ]);
  setDayStart(s.prefs?.dayStart ?? DEFAULT_DAY_START);
  setWeekStart(s.prefs?.weekStart ?? DEFAULT_WEEK_START);
  setAppleSleep(s.prefs?.appleSleep === true);
  const lib = s.library || { foods: [], meals: [], rewards: [] };
  // Real use has begun once anything of yours is stored: Health days or any record (examples aside),
  // in any department. From then on samples never come back on their own, even if everything is deleted.
  const held = measure({ days: s.days, library: lib });
  const real = held.days > 0 || held.records > 0;
  if (real && s.prefs?.showSample !== false) {
    s.prefs = { ...s.prefs, showSample: false };
    api.putPrefs({ showSample: false }).catch(() => {});
  }
  // Exploring is chosen in Settings, for this tab only: your records are hidden, and changes made here stay in the
  // tab (saveRecord, saveHQ, and sampleGuard in store.js for the rest); leaving reloads everything from the server.
  const explore = sampleGuard.on;
  const demo = explore || (!real && s.prefs?.showSample !== false);
  const sample = demo ? seed(todayKey()) : null;
  const raw = demo ? sample.days : s.days;
  const plan = explore ? DEMO_PLAN : s.plan || (demo ? DEMO_PLAN : null);
  const base = explore ? { foods: [], meals: [], rewards: [] } : lib; // explore shows samples only, never yours mixed in
  state = {
    ...s, demo, explore, hasReal: real, raw, days: resolveAll(raw),
    goals: { ...s.goals, plan }, plan, savedPlan: s.plan || null,
    library: demo ? { ...base, foods: [...(base.foods || []), ...sample.library.foods], meals: [...(base.meals || []), ...sample.library.meals], ...demoRecords(base, todayKey()) } : lib,
    serverLibrary: lib, serverRaw: explore ? s.days : null, // exploring: your own days, kept for Export only
    achievements: s.achievements || { tiers: {}, catalog: [], ledger: { initializedAt: null, entries: {} } },
  };
  if (demo) state.achievements = { ...state.achievements, ledger: null }; // a sample ledger is made on first draw
  rememberStamps(lib); // the server's version of every record, for conflict-safe saves
  settingsInfo = st;
  state.notifs = notifs;
  state.notifySettings = notifySettings;
  // Reminders and digests run on the server, so it needs your time zone.
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (notifySettings && tz && notifySettings.settings.timeZone !== tz) {
    notifySettings.settings.timeZone = tz;
    api.putNotifSettings({ timeZone: tz }).catch(() => {});
  }
  checkPushHere();
  // This browser's recovery copy: refreshed from real data, offered back if the log ever comes back empty.
  if (real && !explore) await saveCopy(copyDoc());
  if (cleanHQ(s.hq).privacy.browserCopy === false) await forgetCopy();
  state.copyInfo = await loadCopy();
  state.localCopy = real || explore ? null : state.copyInfo;
  // Saved defaults open the charts; a tab clicked this session wins until the tab closes.
  for (const k of PREF_KEYS) if (!(k in sessionUi) && s.prefs?.[k] !== undefined) ui[k] = s.prefs[k];
}

const UI_KEY = "ash-health-ui";
const PREF_KEYS = ["weightRange", "trendRange", "trendMetric", "sleepN"];
const ui = {
  weightRange: "90", trendMetric: "calories", trendRange: 30, sleepN: 7,
  heatWeek: 0, calMonth: 0, fitWeek: 0, wgWeek: 0, demoHidden: false, foodDay: null, libTab: "recent", histDays: 14, sheetTab: "recent",
  groomDay: null, groomCal: 0, groomOpen: {}, groomEditOpen: false, groomPickOpen: {}, lookDay: null,
  hydDay: null, hydRange: "week", hydSettingsOpen: false,
  stepsDay: null, stepsRange: "week", stepsSettingsOpen: false,
  readDay: null, readRange: "week", readTimer: null,
};
let sessionUi = {};
try { const v = Number(localStorage.getItem("ash-health-advice-dismissed")); if (Number.isFinite(v) && v > 0) ui.adviceDismissed = v; } catch { /* fine */ }
try { sessionUi = JSON.parse(sessionStorage.getItem(UI_KEY) || "{}") || {}; } catch { /* fresh */ }
Object.assign(ui, sessionUi, { heatWeek: 0, calMonth: 0, fitWeek: 0, wgWeek: 0, foodDay: null, histDays: 14, groomDay: null, groomCal: 0, lookDay: null, hydDay: null, stepsDay: null, readDay: null });
ui.readTimer = loadTimer(); // the reading timer lives in this browser, so it survives a reload
const keepUi = () => {
  sessionUi = { ...ui };
  try { sessionStorage.setItem(UI_KEY, JSON.stringify(ui)); } catch { /* fine */ }
};

const view = document.getElementById("view");
const railEl = document.getElementById("rail");
initPointerLight(view);
/* The achievements result for the current draw, and badges first seen on this trophy-room visit. */
let ach = null;
let fresh = new Set();
const ctx = () => ({ state, g: state.goals, days: state.days, raw: state.raw, today: todayKey(), ui, settings: settingsInfo, revealed, ach: ach || evaluateAll(), fresh, page: page(), params: routeParams });

function evaluateAll() {
  const a = state.achievements || {};
  ach = evaluate({
    days: state.days, g: state.goals, today: todayKey(),
    catalog: buildCatalog(a.catalog, a.tiers), rewards: state.library?.rewards || [],
  });
  return ach;
}

/** The page in the address: "#/tasks?open=t_1" → "tasks" (params kept for the page to read). */
let routeParams = {};
function page() {
  const [raw, qs] = location.hash.replace(/^#\/?/, "").split("?");
  routeParams = qs ? Object.fromEntries(new URLSearchParams(qs)) : {};
  const h = ALIASES[raw] ?? raw;
  return PAGES[h] ? h : "overview";
}
/** Change this page's params (calendar view and date, a task list…): kept in the address, without a scroll jump. */
function setRouteParams(p) {
  const path = location.hash.replace(/^#\/?/, "").split("?")[0];
  const clean = Object.fromEntries(Object.entries(p || {}).filter(([, v]) => v != null && v !== ""));
  const qs = new URLSearchParams(clean).toString();
  history.replaceState(null, "", `#/${path}${qs ? `?${qs}` : ""}`);
  routeParams = clean;
  keepUi();
  render();
}

/* ── drawing ───────────────────────────────────────────────────────────── */

let lastJourney = 0;

let drawnPage = null; // the page last drawn: a navigation to another page cross-fades
function render() {
  const p = page();
  drawnPage = p;
  evaluateAll();
  const ledger = ledgerNow();
  const unseen = unseenUnlocks(ach, ledger);
  if (p === "achievements") {
    // Visiting the trophy room is seeing them: mark them new here, and celebrated.
    for (const t of unseen) fresh.add(t.id);
    if (unseen.length) ackUnlocks(unseen.map((t) => t.id));
  } else fresh = new Set();
  const c = ctx();
  const dept = deptOf(p);
  document.body.dataset.dept = dept?.id || "global";
  railEl.innerHTML = rail(c);
  beforeDraw(view, p);
  // a search box that redraws the page as you type keeps its focus and caret
  const ae = document.activeElement, keep = ae && view.contains(ae) && ae.dataset?.actInput ? { a: ae.dataset.actInput, s: ae.selectionStart } : null;
  view.innerHTML = PAGES[p].render(c);
  if (keep) { const el = view.querySelector(`[data-act-input="${keep.a}"]`); if (el) { el.focus(); try { el.setSelectionRange(keep.s, keep.s); } catch { /* not a text box */ } } }
  decorateHeads(view);
  document.title = p === "overview" ? "Ash HQ" : `${PAGES[p].title} · Ash HQ`;
  document.querySelectorAll("aside [data-page]").forEach((a) => a.classList.toggle("on", a.dataset.page === p));
  syncTabbar(p);
  mountCharts(c);
  animateJourney();
  syncPill();
  syncBell(p);
  syncAchievements(p === "achievements" ? [] : unseenUnlocks(ach, ledgerNow()));
  syncGroomNav(c);
  afterDraw(view, p);
  for (const [id, fn] of Object.entries(R.counts)) { const el = document.getElementById(id); if (el) el.textContent = fn(c) || ""; }
  PAGES[p].mount?.(view, c);
  paintIx(view);
  if (panel) refreshPanel();
  for (const fn of R.onDraw || []) { try { fn(c); } catch (err) { console.warn("onDraw", err); } } // e.g. Autopilot's trusted changes
}

/* ── drink amounts in any unit: "16 oz", "1.5 L", "2 cups", or a number in the picked unit ── */
const MAX_DRINK_ML = 5000;
/** The amount box `name` in form f → { ml, unit }, or null (with a word to say why). */
function readAmount(f, name) {
  const box = f.elements[name];
  const p = parseVolume(box.value, f.elements[`${name}Unit`]?.value || "ml");
  if (!p) { toast("Type an amount, like 16 oz, 500 ml or 1.5 L."); box.focus(); return null; }
  if (p.ml > MAX_DRINK_ML) { toast("That's over 5 L — log it as a few drinks."); box.focus(); return null; }
  return { ml: Math.round(p.ml), unit: p.unit, value: p.value };
}
/** Keep the conversion line under an amount box current; a unit typed in the box selects itself. */
function volPreview(wrap, from) {
  const box = wrap.querySelector('input[type="text"]');
  const radios = [...wrap.querySelectorAll('input[type="radio"]')];
  const out = wrap.querySelector(".hconv");
  if (from?.type === "radio") box.value = box.value.replace(/[^\d.,\s]+.*$/, "").trim(); // picking a unit: the number stays, the unit word goes
  const picked = radios.find((r) => r.checked)?.value || "ml";
  const p = parseVolume(box.value, picked);
  if (p && p.unit !== picked) { const r = radios.find((x) => x.value === p.unit); if (r) r.checked = true; }
  out.textContent = !box.value.trim() ? "" : !p ? "Type a number, like 16 oz or 0.5 L" : p.ml > MAX_DRINK_ML ? "Over 5 L — split it into a few drinks" : convText(p.ml, p.unit);
}
document.addEventListener("input", (e) => {
  const wrap = e.target.closest?.("[data-vol]");
  if (wrap) volPreview(wrap, e.target);
  if (e.target.form?.dataset.form === "hydration") syncCheckpointHints(e.target.form);
});
document.addEventListener("reset", (e) => { for (const w of e.target.querySelectorAll?.("[data-vol] .hconv") || []) w.textContent = ""; }, true);

/* Goals form: the calorie success zone moves with the target as you change it (same width), until you set the zone yourself. */
document.addEventListener("change", (e) => {
  const f = e.target.form;
  if (f?.dataset.form !== "goals") return;
  if (e.target.name === "kcalLow" || e.target.name === "kcalHigh") { f.dataset.zoneOwn = "1"; return; }
  if (e.target.name !== "kcalTarget" || f.dataset.zoneOwn) return;
  const t = Number(e.target.value), was = Number(f.dataset.zoneFrom ?? e.target.defaultValue);
  if (!(t > 0) || !Number.isFinite(was) || t === was) return;
  for (const n of ["kcalLow", "kcalHigh"]) f.elements[n].value = Number(f.elements[n].value) + (t - was);
  f.dataset.zoneFrom = String(t);
});

/* ── phones: a tab bar along the bottom, and the rail as a "More" sheet ── */
const moreBtn = document.querySelector(".tabbar .tmore");
function syncTabbar(p) {
  const d = deptOf(p)?.id || "";
  const tabs = [...document.querySelectorAll(".tabbar [data-tab]")];
  const on = (a) => a.dataset.tab === d || a.dataset.tab === p; // a department, or a page of its own (Action Center)
  tabs.forEach((a) => a.classList.toggle("on", on(a)));
  moreBtn?.classList.toggle("on", !tabs.some(on));
}
function setMore(open) {
  if (document.body.classList.contains("sheet-open") === open) return;
  document.body.classList.toggle("sheet-open", open);
  moreBtn?.setAttribute("aria-expanded", String(open));
  if (open) document.querySelector("aside nav a.on, aside nav a")?.focus({ preventScroll: true });
  else if (document.activeElement?.closest("aside")) moreBtn?.focus({ preventScroll: true });
}
document.addEventListener("click", (e) => {
  const m = e.target.closest("[data-more]");
  if (m) return setMore(m.dataset.more === "toggle" ? !document.body.classList.contains("sheet-open") : false);
  if (document.body.classList.contains("sheet-open") && e.target.closest("aside a, aside button")) setMore(false);
});
addEventListener("hashchange", () => setMore(false));
addEventListener("keydown", (e) => { if (e.key === "Escape") setMore(false); });

/* ── notifications: the bell, and this device's push ─────────────────── */

function syncBell(p) {
  const el = document.getElementById("bellcount");
  const n = state.notifs?.unread || 0;
  if (el) { el.hidden = !n; el.textContent = n > 99 ? "99+" : String(n); }
  const bell = document.querySelector("aside .bell");
  if (bell) bell.setAttribute("aria-label", n ? `Notifications, ${n} new` : "Notifications");
  // Opening the page is reading them: they stay marked new for this visit.
  if (p === "notifications" && n) {
    const ids = state.notifs.items.filter((i) => !i.readAt).map((i) => i.id);
    ui.notifFresh = new Set([...(ui.notifFresh || []), ...ids]);
    for (const i of state.notifs.items) if (!i.readAt) i.readAt = new Date().toISOString();
    state.notifs.unread = 0;
    if (el) el.hidden = true;
    api.notifRead(ids).catch(() => {});
  } else if (p !== "notifications") ui.notifFresh = new Set();
}

async function pollNotifications() {
  if (document.visibilityState !== "visible") return;
  const n = await api.notifications().catch(() => null);
  if (!n) return;
  const changed = JSON.stringify(n.items.map((i) => i.id)) !== JSON.stringify((state.notifs?.items || []).map((i) => i.id));
  state.notifs = n;
  if (page() === "notifications" && changed) render();
  else syncBell(page());
}
setInterval(pollNotifications, 120_000);

/** Is this browser signed up for push? "on" · "off" · "denied" · "unsupported". */
async function checkPushHere() {
  let v = "unsupported";
  try {
    if ("serviceWorker" in navigator && "PushManager" in window && "Notification" in window) {
      if (Notification.permission === "denied") v = "denied";
      else {
        const reg = await navigator.serviceWorker.getRegistration("/");
        v = (await reg?.pushManager.getSubscription()) ? "on" : "off";
      }
    }
  } catch { v = "unsupported"; }
  if (ui.pushHere !== v) { ui.pushHere = v; if (page() === "settings") render(); }
}

async function pushOn() {
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) throw new Error("This browser can't receive push notifications.");
  const perm = await Notification.requestPermission();
  if (perm !== "granted") throw new Error(perm === "denied" ? "Notifications are blocked for this site — allow them in your browser's site settings." : "Permission wasn't given, so nothing changed.");
  const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  await navigator.serviceWorker.ready;
  const key = state.notifySettings?.push?.publicKey || (await api.notifSettings()).push.publicKey;
  const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) }));
  await api.pushSubscribe(sub.toJSON());
}
async function pushOff() {
  const reg = await navigator.serviceWorker?.getRegistration("/");
  const sub = await reg?.pushManager.getSubscription();
  if (sub) { await api.pushUnsubscribe(sub.endpoint).catch(() => {}); await sub.unsubscribe(); }
}

/* ── achievements: the ledger, the sidebar count, the unlock moment ───── */

let ledgerInitSent = false;
/** The ledger of celebrated unlocks. Sample data gets its own, never saved. */
function ledgerNow() {
  const a = state.achievements;
  if (state.demo) {
    if (!a.ledger) {
      // Show the sample's most recent unlock as new; everything older as already seen.
      const unlocked = ach.tiers.filter((t) => t.unlocked).sort((x, y) => (y.unlockedAt || "").localeCompare(x.unlockedAt || ""));
      // a first look at samples celebrates one unlock to show how it works; exploring on purpose celebrates none
      a.ledger = { initializedAt: "sample", entries: Object.fromEntries(unlocked.slice(state.explore ? 0 : 1).map((t) => [t.id, { ackAt: "sample" }])) };
    }
    return a.ledger;
  }
  if (!a.ledger?.initializedAt && !ledgerInitSent && Object.keys(state.raw).length) {
    // First look at achievements: what your history already earned is recorded as historical.
    ledgerInitSent = true;
    const ids = ach.tiers.filter((t) => t.unlocked).map((t) => t.id);
    api.ledger({ init: ids }).then((r) => { state.achievements.ledger = r.ledger; render(); }).catch(() => { ledgerInitSent = false; });
  }
  return a.ledger;
}

function ackUnlocks(ids) {
  const at = new Date().toISOString();
  const l = state.achievements.ledger || (state.achievements.ledger = { initializedAt: at, entries: {} });
  for (const id of ids) l.entries[id] = { ...(l.entries[id] || {}), ackAt: at };
  if (!state.demo) api.ledger({ ack: ids }).catch(() => {});
}

const celebrateEl = document.getElementById("celebrate");
let shownUnlocks = [];
/** Steps left in today's grooming routine, on the rail. */
function syncGroomNav(c = ctx()) {
  const el = document.getElementById("groomnav");
  if (el) { const left = groomLeft(c); el.textContent = left ? `${left} left` : ""; }
  const hy = document.getElementById("hydnav");
  if (hy) { const p = hydPct(c); hy.textContent = p == null ? "" : `${p}%`; }
  const st = document.getElementById("stepsnav");
  if (st) { const p = stepsPct(c); st.textContent = p == null ? "" : `${p}%`; }
  const rd = document.getElementById("readnav");
  if (rd) { const p = readingPct(c); rd.textContent = ui.readTimer?.running ? "●" : p == null ? "" : `${p}%`; }
}
function syncAchievements(unseen) {
  const nav = document.getElementById("achnav");
  if (nav) nav.innerHTML = `${ach.unlockedCount}/${ach.total}${unseen.length ? `<i class="navdot" title="${unseen.length} new"></i><span class="sr-only">, ${unseen.length} new</span>` : ""}`;
  const html = celebration(ctx(), unseen, ledgerNow());
  shownUnlocks = unseen.map((t) => t.id);
  if (celebrateEl.dataset.sig !== shownUnlocks.join(",")) {
    celebrateEl.innerHTML = html;
    celebrateEl.dataset.sig = shownUnlocks.join(",");
  }
  celebrateEl.hidden = !html;
}

/** The rail's status line: when Apple Health last reached the server. */
function syncPill() {
  const el = document.getElementById("syncpill");
  if (!el) return;
  const at = state.lastSync?.at ? new Date(state.lastSync.at) : null;
  el.querySelector("span:last-child").textContent = at ? `Apple Health · ${ago(at)}` : "Apple Health not synced yet";
  el.classList.toggle("stale", !at || Date.now() - at > 36 * 3600 * 1000);
}

function mountCharts(c = ctx()) {
  view.querySelectorAll("[data-chart]").forEach((el) => {
    const w = Math.floor(el.clientWidth);
    if (!w) return;
    el.innerHTML = CHARTS[el.dataset.chart](c, w);
    el.dataset.w = w;
  });
}

/** The marker travels from where it last stood, so a new weigh-in visibly moves it. */
function animateJourney() {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  view.querySelectorAll(".journey").forEach((j) => {
    const mark = j.querySelector("[data-anim-left]");
    const fill = j.querySelector("[data-anim-w]");
    const to = Number(mark.dataset.animLeft);
    mark.style.left = `${reduce ? to : lastJourney}%`;
    fill.style.width = `${reduce ? to : lastJourney}%`;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      mark.style.left = `${to}%`;
      fill.style.width = `${to}%`;
    }));
    lastJourney = to;
  });
}

let rz;
new ResizeObserver(() => {
  clearTimeout(rz);
  rz = setTimeout(() => {
    const stale = [...view.querySelectorAll("[data-chart]")].some((el) => Math.floor(el.clientWidth) !== Number(el.dataset.w));
    if (stale) mountCharts();
  }, 80);
}).observe(view);

/**
 * Draw the change now, send it, and if the server refuses, say so and
 * redraw from what the server actually holds.
 */
async function commit(send, opts = {}) {
  render();
  return deliver(send, { loud: true, ...opts }); // how it went: "saved", "queued", "sample", "failed"…
}

/* ── saving honestly ───────────────────────────────────────────────────────
   Every save is counted until the server confirms it. A save that fails
   because the connection dropped is kept, in order, and sent again when
   you're back online — the page says so and never claims it was saved. A
   save the server refuses is reported and the page redraws from what the
   server holds. Leaving the page while anything is unsent asks first. */
const saving = { pending: 0, waiting: [], failed: null, signedOut: false, netOff: typeof navigator !== "undefined" && navigator.onLine === false };
const offline = (err) => err instanceof TypeError || (typeof navigator !== "undefined" && navigator.onLine === false);
const saveEl = document.getElementById("savestate");
function showSaving() {
  if (!saveEl) return;
  const n = saving.waiting.length;
  const changes = `${n} change${n === 1 ? "" : "s"} not saved yet`;
  saveEl.hidden = !(saving.pending || n || saving.netOff || saving.signedOut);
  saveEl.className = `savestate${n || saving.netOff || saving.signedOut ? " off" : ""}${saving.signedOut ? " signin" : ""}`;
  if (saving.signedOut) {
    // the session ended: what you changed stays here; signing in (another tab) lets it be sent
    saveEl.innerHTML = `Signed out${n ? ` · ${changes}` : ""} · <button type="button" data-act="save-signin">Sign in again</button>`;
    return;
  }
  // Sprint 12: an edit this device couldn't store (the limit, or storage full or blocked) is said so, never hidden
  const memOnly = saving.waiting.filter((w) => w.conflict?.memOnly === "full" || w.conflict?.memOnly === "storage").length;
  saveEl.textContent = n ? `Offline · ${changes}${memOnly ? ` · ${memOnly} only in this tab: keep it open` : ""}` : saving.netOff ? "Offline · changes wait here until you're back" : "Saving…";
}
/* The session ended mid-edit: keep the change (like offline) rather than leaving for the sign-in page.
   Reads with nothing unsaved still go to sign-in as before. */
setAuthLostHandler(({ write, elsewhere }) => {
  if (elsewhere) clearPrivateLocal(); // Sprint 12: signed out from another device: private data kept here goes
  if (!write && !saving.waiting.length && !saving.pending) return false;
  saving.signedOut = true; showSaving();
  return true;
});
async function afterSignIn() {
  if (!saving.signedOut) return;
  try { const r = await fetch("/api/security/fresh", { credentials: "same-origin" }); if (r.status === 401) return; } catch { return; }
  saving.signedOut = false; showSaving();
  await sendWaiting();
}
addEventListener("focus", afterSignIn);
document.addEventListener("visibilitychange", () => { if (!document.hidden) afterSignIn(); });
/* network state: a plain "Offline" note while the connection is gone; back online, waiting changes go first,
   then the page catches up with anything that changed elsewhere meanwhile */
addEventListener("offline", () => { saving.netOff = true; showSaving(); });
addEventListener("online", async () => {
  saving.netOff = false; showSaving();
  await sendWaiting();
  if (!saving.waiting.length && !saving.signedOut && !busyHere()) { try { await refresh(); render(); } catch { /* the next save or refresh will catch up */ } }
});
/**
 * Send one save. Resolves "saved", "queued" (offline: retried later),
 * "sample" (exploring) or "failed". loud: on a refusal, alert and redraw from
 * the server (form saves); quiet saves (autosave) only report.
 */
/* Saves of one record (same key) go one at a time, in order: the second waits for the first, so it is
   sent with the version the first one produced. Different records don't wait for each other. */
const lanes = new Map();
function deliver(send, opts = {}) {
  if (!opts.key) return deliverNow(send, opts);
  const p = (lanes.get(opts.key) || Promise.resolve()).catch(() => {}).then(() => deliverNow(send, opts));
  lanes.set(opts.key, p);
  p.finally(() => { if (lanes.get(opts.key) === p) lanes.delete(opts.key); });
  return p;
}
/* An edit the server refused because the record changed elsewhere is kept here (this browser only),
   so nothing you typed is lost: the Action Center offers to apply it anyway or let it go. */
const CONFLICTS_KEY = "ash-conflicts";
function conflicts() { try { return JSON.parse(localStorage.getItem(CONFLICTS_KEY) || "[]"); } catch { return []; } }
function keepConflict(c) {
  const list = conflicts().filter((x) => !(x.kind === c.kind && x.rec.id === c.rec.id));
  list.push(c);
  try { localStorage.setItem(CONFLICTS_KEY, JSON.stringify(list.slice(-20))); } catch { /* storage full or blocked */ }
}
function dropConflict(kind, id) {
  try { localStorage.setItem(CONFLICTS_KEY, JSON.stringify(conflicts().filter((x) => !(x.kind === kind && x.rec.id === id)))); } catch { /* fine */ }
}
/* Sprint 11 §28: an edit that has to wait is also kept in this browser's storage (hq/outbox.js), so closing the
   tab doesn't lose it; private groups only if allowed on this device, never for samples.
   Sprint 12: each tab keeps its own entry per record; an edit that can't be stored (the limit, storage full or
   blocked) is said so and marked "only in this tab"; nothing already stored is pushed out. */
const TAB = tabId(sessionStorage);
const keepHere = () => { try { return localStorage.getItem(OUTBOX_PREF) !== "0"; } catch { return false; } };
const mayKeepEntry = (e) => mayKeep(groupOf(e.kind, e.rec), cleanHQ(state.hq).privacy.local, keepHere());
function persistUnsent(c) {
  if (!c?.kind || !c.rec?.id) return;
  if (!mayKeepEntry(c)) { c.memOnly = "private"; return; } // by your choice: it waits in this tab only
  let r;
  try { r = keepUnsent(localStorage, { kind: c.kind, rec: c.rec, base: stamps.get(`${c.kind}:${c.rec.id}`) ?? null, tab: c.tab ?? TAB }); } catch { r = { ok: false, reason: "storage" }; }
  if (r.ok) { c.memOnly = null; c.tab = c.tab ?? TAB; return; }
  c.memOnly = r.reason;
  toast(r.reason === "full" ? "This device already holds 200 unsent changes, so this one is kept in this tab only. Keep the tab open until you're back online." : "This browser couldn't store that change (its storage is full or blocked), so it's kept in this tab only. Keep the tab open until you're back online.");
  showSaving();
}
/** Sprint 12: private data kept on this device (unsent private edits, refused private edits, the travel copy) goes. */
function clearPrivateLocal() {
  try {
    const gone = purgeUnsent(localStorage, (e) => !groupOf(e.kind, e.rec));
    const before = conflicts();
    const keptC = before.filter((c) => !groupOf(c.kind, c.rec));
    if (keptC.length !== before.length) localStorage.setItem(CONFLICTS_KEY, JSON.stringify(keptC));
    removeTravelCopy();
    if (gone.length || keptC.length !== before.length) toast("You were signed out from another device, so private changes kept on this device were removed.");
  } catch { /* storage blocked: nothing was kept */ }
}
/** Sprint 12: a privacy permission taken away (or "keep unsent changes" off): those entries leave this device now. */
function enforceLocalPrivacy() {
  let gone = [];
  try { gone = purgeUnsent(localStorage, mayKeepEntry); } catch { return; }
  if (!gone.length) return;
  for (const w of saving.waiting) if (gone.some((e) => e.kind === w.conflict?.kind && e.rec.id === w.conflict?.rec?.id)) w.conflict.memOnly = "private";
  toast(`${gone.length} unsent change${gone.length === 1 ? " was" : "s were"} removed from this device's storage, as you chose. ${gone.length === 1 ? "It still waits" : "They still wait"} in this tab until sent.`);
  showSaving();
}
/** Sprint 12: discard every unsent change on this device: storage, this tab's memory, and (via the marker) other tabs. */
function discardAllUnsent() {
  let n = 0;
  try { n = discardUnsent(localStorage); } catch { /* storage blocked */ }
  const mem = saving.waiting.filter((w) => w.conflict?.kind).length;
  saving.waiting = saving.waiting.filter((w) => !w.conflict?.kind); // health days keep their own queue
  showSaving();
  return Math.max(n, mem);
}
addEventListener("storage", (e) => {
  if (e.key === DISCARD_KEY) { const at = discardedAt(localStorage); const before = saving.waiting.length; saving.waiting = saving.waiting.filter((w) => !w.conflict?.kind || (w.at || 0) > at); if (saving.waiting.length !== before) { toast("Unsent changes were discarded in another tab, so they won't be sent from here either."); showSaving(); } }
});
/** The server already holds exactly this edit (a save that landed but whose reply was lost): not a conflict. */
const stable = (v) => (Array.isArray(v) ? `[${v.map(stable).join(",")}]` : v && typeof v === "object" ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(",")}}` : JSON.stringify(v));
const content = (r) => { const { updatedAt: _u, createdAt: _c, hist: _h, _base: _b, _by: _y, ...rest } = r || {}; return stable(rest); };
const alreadyThere = (mine, theirs) => !!(mine && theirs && content(mine) === content(theirs));
const forgetUnsent = (c) => { if (c?.kind && c.rec?.id) { try { dropUnsent(localStorage, c.kind, c.rec.id, c.tab ?? TAB); } catch { /* fine */ } } };
/**
 * At start: send what an earlier visit couldn't, each against the version it was based on (never overwriting a newer
 * one). Sprint 12: one tab at a time; nothing while exploring samples; entries older than 7 days go to the Action
 * Center (apply or let go) instead of being sent or deleted; entries this device may no longer keep leave storage now
 * (they're still sent); two tabs' edits to one record are both sent, oldest first (the second meets the first as a
 * conflict, unless they're identical).
 */
async function replayUnsent() {
  if (state.explore) return; // your real edits wait until you're back to your data
  await withLock("ash-outbox-replay", async () => {
    let r;
    try { r = pruneUnsent(localStorage); } catch { return; }
    if (r.expired.length) {
      for (const e of r.expired) keepConflict({ kind: e.kind, rec: e.rec, label: KINDS[e.kind]?.label, theirs: null, at: e.at, reason: "expired" });
      toast(`${r.expired.length} change${r.expired.length === 1 ? "" : "s"} made offline more than 7 days ago ${r.expired.length === 1 ? "wasn't" : "weren't"} sent automatically. ${r.expired.length === 1 ? "It's" : "They're"} in the Action Center to apply or let go.`);
    }
    try { purgeUnsent(localStorage, mayKeepEntry); } catch { /* fine */ }
    let list = r.kept.filter((e) => { if (KIND_IDS.includes(e.kind) && !String(e.rec.id).startsWith("demo_")) return true; forgetUnsent(e); return false; });
    list = list.filter((e) => !saving.waiting.some((w) => w.conflict?.kind === e.kind && w.conflict?.rec?.id === e.rec.id && (w.conflict?.tab ?? TAB) === (e.tab ?? null))); // already queued in this tab
    if (!list.length) return;
    list.sort((a, b) => String(a.at).localeCompare(String(b.at)));
    for (const e of list) {
      const key = `${e.kind}:${e.rec.id}`, qkey = `${key}:${e.tab || ""}`, l = state.library?.[`${e.kind}s`] || [];
      state.library = { ...state.library, [`${e.kind}s`]: l.some((x) => x.id === e.rec.id) ? l.map((x) => (x.id === e.rec.id ? e.rec : x)) : [...l, e.rec] }; // show your unsent version meanwhile
      saving.waiting = saving.waiting.filter((w) => w.key !== qkey);
      const conflict = { kind: e.kind, rec: e.rec, label: KINDS[e.kind]?.label, tab: e.tab ?? null, memOnly: mayKeepEntry(e) ? null : "private" };
      saving.waiting.push({ key: qkey, at: Date.parse(e.at) || Date.now(), conflict, send: async () => { const res = await api.putItem(e.kind, { ...e.rec, ...(e.base ? { _base: e.base } : {}) }); if (res?.item?.updatedAt) stamps.set(key, res.item.updatedAt); return res; } });
    }
    showSaving();
    toast(`${list.length} change${list.length === 1 ? "" : "s"} made offline on this device ${list.length === 1 ? "is" : "are"} being sent`);
    if (navigator.onLine !== false) await sendWaiting();
  });
}
async function deliverNow(send, { loud = false, key = null, conflict = null } = {}) {
  saving.pending += 1; showSaving();
  try {
    await send();
    forgetUnsent(conflict);
    queueCopy();
    announce();
    return "saved";
  } catch (err) {
    if (err.signedOut) {
      if (key) saving.waiting = saving.waiting.filter((w) => w.key !== key);
      saving.waiting.push({ send, key, conflict, at: Date.now() });
      toast("You're signed out, so that change isn't saved yet. Sign in again and it's sent.");
      return "queued";
    }
    if (err.message === "Signed out") return "failed";
    // exploring samples: refused before it left the page; what you changed is already on it, and stays there
    if (err.sample) { toast("You're exploring sample data, so that stays in this tab and isn't saved."); return "sample"; }
    if (offline(err)) {
      // one entry per record: a newer edit to the same record replaces the older one in the queue
      if (key) saving.waiting = saving.waiting.filter((w) => w.key !== key);
      saving.waiting.push({ send, key, conflict, at: Date.now() });
      persistUnsent(conflict);
      toast("You're offline: that change isn't saved yet. It's sent as soon as you're back online.");
      return "queued";
    }
    if (err.status === 409 && err.data?.conflict && conflict && alreadyThere(conflict.rec, err.data.current)) {
      forgetUnsent(conflict);
      if (err.data.current?.updatedAt) stamps.set(`${conflict.kind}:${conflict.rec.id}`, err.data.current.updatedAt);
      return "saved";
    }
    if (err.status === 409 && err.data?.conflict && conflict) {
      forgetUnsent(conflict);
      keepConflict({ kind: conflict.kind, rec: conflict.rec, label: conflict.label, theirs: err.data.current || null, at: new Date().toISOString() });
      toast(`That ${String(conflict.label || "record").toLowerCase()} changed somewhere else, so your edit wasn't applied. It's kept in the Action Center for you to apply or let go.`);
      await refresh().catch(() => {});
      render();
      return "conflict";
    }
    if (loud) {
      alert(`Couldn't save: ${err.message}`);
      await refresh().catch(() => {});
      render();
    } else toast(`Couldn't save: ${err.message}`);
    return "failed";
  } finally {
    saving.pending -= 1; showSaving();
  }
}
/** Back online: send what waited, oldest first (each save is the whole record or day, so the last one wins). */
async function sendWaiting() {
  if (!saving.waiting.length) return;
  const list = saving.waiting.splice(0);
  let sent = 0, clashed = 0;
  for (const w of list) {
    try { await w.send(); sent += 1; forgetUnsent(w.conflict); } catch (err) {
      // exploring samples: a change made to your own data before you started waits until you're back
      if (offline(err) || err.signedOut || err.sample) { saving.waiting.push(w); continue; }
      if (err.status === 409 && err.data?.conflict && w.conflict && alreadyThere(w.conflict.rec, err.data.current)) {
        forgetUnsent(w.conflict);
        if (err.data.current?.updatedAt) stamps.set(`${w.conflict.kind}:${w.conflict.rec.id}`, err.data.current.updatedAt);
        sent += 1;
        continue;
      }
      if (err.status === 409 && err.data?.conflict && w.conflict) {
        forgetUnsent(w.conflict);
        keepConflict({ kind: w.conflict.kind, rec: w.conflict.rec, label: w.conflict.label, theirs: err.data.current || null, at: new Date().toISOString() });
        clashed += 1;
        continue;
      }
      toast(`Couldn't save one change: ${err.message}`);
    }
  }
  if (clashed) { toast(`${clashed} offline edit${clashed === 1 ? "" : "s"} weren't applied because ${clashed === 1 ? "that record" : "those records"} changed elsewhere. They're kept in the Action Center.`); await refresh().catch(() => {}); render(); }
  showSaving();
  if (sent && !saving.waiting.length) { toast(`Back online: ${sent} change${sent === 1 ? "" : "s"} saved`); queueCopy(); announce(); }
}
setInterval(() => { if (saving.waiting.length && navigator.onLine !== false && !saving.signedOut) sendWaiting(); }, 30_000);
addEventListener("beforeunload", (e) => {
  if (saving.pending || saving.waiting.length) { e.preventDefault(); e.returnValue = ""; }
});

/* Several tabs: a save in one tells the others, which redraw from the server
   once you're not in the middle of something there. */
const tabs = typeof BroadcastChannel === "function" ? new BroadcastChannel("ash-hq") : null;
let staleTimer = null;
function announce() { try { tabs?.postMessage({ type: "saved", at: Date.now() }); } catch { /* fine */ } }
function busyHere() {
  const a = document.activeElement;
  return !!document.querySelector("dialog[open]") || (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) || saving.pending > 0;
}
function syncFromOtherTab() {
  clearTimeout(staleTimer);
  staleTimer = setTimeout(async () => {
    if (document.hidden || busyHere()) { syncFromOtherTab(); return; }
    try { await refresh(); render(); } catch { /* the next save or refresh will catch up */ }
  }, document.hidden ? 4000 : 1200);
}
if (tabs) tabs.onmessage = (e) => { if (e.data?.type === "saved") syncFromOtherTab(); };

const EXPLORE_KEY = "ash-explore";
/** Exploring sample data (Settings → Display): this tab only, so a reload elsewhere never shows samples by surprise. */
function exploring() { try { return sessionStorage.getItem(EXPLORE_KEY) === "1"; } catch { return false; } }
function setExploring(on) { try { if (on) sessionStorage.setItem(EXPLORE_KEY, "1"); else sessionStorage.removeItem(EXPLORE_KEY); } catch { /* fine */ } }

/** This browser's recovery copy: your export without the private groups you haven't allowed in (Settings → Ash HQ). */
function copyDoc() {
  const hq = cleanHQ(state.hq);
  if (hq.privacy.browserCopy === false) return null;
  return stripPrivate(exportDoc(), hq.privacy.local);
}

/** Everything you've logged and chosen, as one file (Export, and this browser's recovery copy). */
function exportDoc() {
  return {
    days: state.explore ? state.serverRaw || {} : state.demo ? {} : state.raw, goals: state.goals, library: state.demo ? state.serverLibrary : state.library, plan: state.savedPlan,
    grooming: state.grooming || null, hq: state.hq || null,
    achievements: { tiers: state.achievements?.tiers || {}, ledger: state.demo ? null : state.achievements?.ledger || null },
    prefs: state.prefs,
    exportedAt: new Date().toISOString(), format: "ash-health/3 (per-source buckets, food diary, library)",
  };
}
/** Rewrite (or delete) this browser's copy at once, after its privacy settings change. */
async function refreshCopy() {
  clearTimeout(copyTimer);
  const doc = copyDoc();
  if (!doc) { await forgetCopy(); state.copyInfo = null; return; }
  if (state.demo) return;
  if (await saveCopy(doc, { force: true })) state.copyInfo = await loadCopy();
}
let copyTimer;
/** After a save, refresh this browser's copy a few seconds later (it skips itself if one is fresh). */
function queueCopy() {
  if (state.demo) return;
  clearTimeout(copyTimer);
  copyTimer = setTimeout(async () => {
    const doc = copyDoc();
    if (doc && await saveCopy(doc)) state.copyInfo = await loadCopy();
  }, 4000);
}

function download(doc, name) {
  const blob = new Blob([JSON.stringify(doc, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** A first real save replaces the sample days rather than joining them. */
function leaveDemo() {
  if (!state.demo || state.explore) return; // while exploring, nothing leaves sample mode but “Back to my data”
  state.demo = false;
  state.raw = {};
  state.days = {};
  // Sample foods leave with the sample days; anything you saved stays.
  const keep = (list) => (list || []).filter((x) => !String(x.id).startsWith("demo_"));
  state.library = { ...state.library, foods: keep(state.library.foods), meals: keep(state.library.meals) }; // recipes, products… stay
  // Sample tasks, events, accounts… leave too: they only ever existed on this page.
  for (const k of KIND_IDS) if (state.library[`${k}s`]) state.library[`${k}s`] = keep(state.library[`${k}s`]);
  state.plan = state.savedPlan;
  state.goals = { ...state.goals, plan: state.savedPlan };
  state.achievements.ledger = null;
}

/* ── tooltip ───────────────────────────────────────────────────────────── */

const tipEl = document.getElementById("tip");
function showTip(target, x, y) {
  const lines = target.dataset.tip.split("|");
  tipEl.innerHTML = `<b>${esc(lines[0])}</b>${lines.slice(1).map((l) => `<span>${esc(l)}</span>`).join("")}`;
  tipEl.hidden = false;
  const r = tipEl.getBoundingClientRect();
  let left = x + 14, top = y - r.height - 12;
  if (left + r.width > innerWidth - 8) left = x - r.width - 14;
  if (top < 8) top = y + 18;
  tipEl.style.transform = `translate(${Math.max(8, left)}px, ${top}px)`;
}
/* Charts: the column under the pointer gets .on (a shared chart draws its
   guide line from it). A finger keeps its first target while it moves, so a
   touch drag looks up what's under it: dragging sideways across a chart
   scrubs through its columns (charts allow only vertical panning). */
let tipOn = null, touchTipped = null, lastPointer = "mouse";
function markTip(t) {
  if (tipOn === t) return;
  tipOn?.classList.remove("on");
  tipOn = t;
  t?.classList.add("on");
}
function hideTip() { tipEl.hidden = true; markTip(null); }
document.addEventListener("pointermove", (e) => {
  const under = e.pointerType === "mouse" ? e.target : document.elementFromPoint(e.clientX, e.clientY);
  const t = under?.closest?.("[data-tip]");
  if (t) { showTip(t, e.clientX, e.clientY); markTip(t); }
  else if (e.pointerType === "mouse") hideTip();
});
document.addEventListener("pointerdown", (e) => {
  lastPointer = e.pointerType;
  if (e.pointerType === "mouse") return;
  const t = e.target.closest?.("[data-tip]");
  if (t) { showTip(t, e.clientX, e.clientY); markTip(t); } else { hideTip(); touchTipped = null; }
});
// A tap on a chart column that links somewhere shows its numbers first; a second tap follows the link.
document.addEventListener("click", (e) => {
  const a = e.target.closest?.("svg a[data-tip]");
  if (!a || lastPointer === "mouse") return;
  if (touchTipped !== a) { e.preventDefault(); e.stopPropagation(); touchTipped = a; }
}, true);
document.addEventListener("focusin", (e) => {
  const t = e.target.closest?.("[data-tip]");
  if (t) { const r = t.getBoundingClientRect(); showTip(t, r.left + r.width / 2, r.top); markTip(t); }
});
document.addEventListener("focusout", hideTip);
// Scrolling hides the tooltip, except one held by keyboard focus (focusing a chart point scrolls it into view): that one follows it.
addEventListener("scroll", () => {
  if (tipOn && document.activeElement === tipOn) { const r = tipOn.getBoundingClientRect(); showTip(tipOn, r.left + r.width / 2, r.top); }
  else hideTip();
}, { passive: true });

/* ── actions ───────────────────────────────────────────────────────────── */

const ACTS = {
  "theme-set": (el) => { setThemePref(el.dataset.v); },
  log: (el) => { if (daydlg.open) daydlg.close(); openLog(el.dataset.key || todayKey()); },
  day: (el) => { openDay(el.dataset.key); return false; },
  fitweek: (el) => { const v = Number(el.dataset.v); ui.fitWeek = v === 0 ? 0 : Math.min(0, ui.fitWeek + v); },
  wgweek: (el) => { const v = Number(el.dataset.v); ui.wgWeek = v === 0 ? 0 : Math.min(0, (ui.wgWeek || 0) + v); },
  "review-all": (el) => {
    const on = el.dataset.v === "hand";
    document.querySelectorAll("#sec-review input[name=keep]").forEach((i) => {
      i.checked = on && !!i.closest(".rvrow").querySelector(".srcTag");
    });
    return false;
  },
  "weight-range": (el) => { ui.weightRange = el.dataset.v; },
  "trend-range": (el) => { ui.trendRange = Number(el.dataset.v); },
  "trend-metric": (el) => { ui.trendMetric = el.dataset.v; },
  "sleep-n": (el) => { ui.sleepN = Number(el.dataset.v); },
  heat: (el) => { const v = Number(el.dataset.v); ui.heatWeek = v === 0 ? 0 : Math.min(0, ui.heatWeek + v); },
  cal: (el) => { const v = Number(el.dataset.v); ui.calMonth = v === 0 ? 0 : Math.min(0, ui.calMonth + v); },
  "demo-hide": () => { ui.demoHidden = true; },
  "copy-text": (el) => { copy(el.dataset.v, el); return false; },
  "demo-clear": async () => {
    if (state.explore) { setExploring(false); await refresh(); render(); toast("Back to your own records"); return false; }
    leaveDemo();
    state.prefs = { ...state.prefs, showSample: false };
    api.putPrefs({ showSample: false }).catch(failed);
  },
  "demo-explore": async () => {
    setExploring(true);
    await refresh();
    if (location.hash !== "#/overview") location.hash = "#/overview"; else render();
    toast("Exploring sample data. Changes you make here stay in this tab");
    return false;
  },
  jump: (el) => {
    const target = document.getElementById(el.dataset.v);
    // Settings shows one group at a time: a jump to a section in another group opens that group first
    if (!target && page() === "settings" && settingsGroupOf(el.dataset.v)) { setRouteParams({ g: settingsGroupOf(el.dataset.v) }); setTimeout(() => document.getElementById(el.dataset.v)?.scrollIntoView({ behavior: "smooth", block: "start" }), 60); return false; }
    target?.scrollIntoView({ behavior: "smooth", block: "start" });
    return false;
  },
  "set-pref": async (el) => {
    const k = el.dataset.k;
    let v = el.dataset.v;
    if (k === "trendRange" || k === "sleepN" || k === "dayStart" || k === "weekStart") v = Number(v);
    if (k === "showSample" || k === "appleSleep") v = v === "true";
    state.prefs = { ...state.prefs, [k]: v };
    if (PREF_KEYS.includes(k)) { ui[k] = v; keepUi(); }
    if (k === "dayStart") { setDayStart(v); state.days = resolveAll(state.raw); }
    if (k === "weekStart") setWeekStart(v);
    if (k === "appleSleep") { setAppleSleep(v); state.days = resolveAll(state.raw); }
    render();
    try {
      await api.putPrefs({ [k]: v });
      if (k === "showSample") { await refresh(); render(); }
    } catch (err) { failed(err); }
  },
  "token-reveal": async (el) => {
    const id = el.dataset.v;
    if (revealed[id]) delete revealed[id];
    else revealed[id] = (await api.revealToken(id).catch(failed))?.token;
    render();
  },
  /* Google Sheet copy */
  "sheet-setup": async () => {
    const r = await api.createBackupLink("Google Sheet").catch(failed);
    if (!r) return;
    revealed[`bl:${r.id}`] = r.token;
    await reload();
    document.querySelector(".sheetsetup")?.scrollIntoView({ behavior: "smooth", block: "start" });
  },
  "sheet-script": async (el) => {
    const key = `bl:${el.dataset.v}`;
    if (revealed[key]) delete revealed[key];
    else revealed[key] = (await api.revealBackupLink(el.dataset.v).catch(failed))?.token;
    render();
  },
  "manifest-copy": (el) => {
    const box = document.querySelector(".manifestbox");
    if (box) copy(box.value, el);
    return false;
  },
  "sheet-copy": (el) => {
    const box = document.querySelector(".scriptbox:not(.manifestbox)");
    if (box) copy(box.value, el);
    return false;
  },
  "sheet-delete": async (el) => {
    if (!confirm("Stop this sheet's nightly copies? The sheet keeps what it already has, but it won't be able to fetch anything new.")) return;
    await api.deleteBackupLink(el.dataset.v).catch(failed);
    delete revealed[`bl:${el.dataset.v}`];
    await reload();
  },
  "token-copy": async (el) => {
    const id = el.dataset.v;
    const token = revealed[id] || (await api.revealToken(id).catch(failed))?.token;
    if (token) copy(token, el);
  },
  "token-rename": async (el) => {
    const t = settingsInfo?.tokens.find((x) => x.id === el.dataset.v);
    const name = prompt("Name this token", t?.name || "");
    if (name === null) return;
    await api.renameToken(el.dataset.v, name).catch(failed);
    await reload();
  },
  "token-rotate": async (el) => {
    const t = settingsInfo?.tokens.find((x) => x.id === el.dataset.v);
    if (!confirm(`Replace “${t?.name}” with a new value? Whatever uses the old one stops syncing until you paste the new one in.`)) return;
    const r = await api.rotateToken(el.dataset.v).catch(failed);
    if (r) revealed[r.id] = r.token;
    await reload();
  },
  "token-delete": async (el) => {
    const t = settingsInfo?.tokens.find((x) => x.id === el.dataset.v);
    if (!confirm(`Delete “${t?.name}”? Whatever uses it stops syncing.`)) return;
    await api.deleteToken(el.dataset.v).catch(failed);
    delete revealed[el.dataset.v];
    await reload();
  },
  "revoke-sessions": async () => {
    if (!confirm("Sign out every other browser and device? This one stays signed in.")) return;
    if (await api.revokeSessions().catch(failed)) alert("Done — every other device is signed out.");
  },
  reset: () => {
    if (!confirm("Erase every logged day, including Apple Health's? Export first if you want a copy.")) return false;
    state.raw = {};
    state.days = {};
    // Erasing is backed up first; reloading shows the way back straight away.
    commit(() => api.eraseDays()).then(reload);
    return false;
  },
  /* food diary */
  "food-day": (el) => {
    const v = Number(el.dataset.v);
    const today = todayKey();
    const next = v === 0 ? today : addDays(foodDay(ctx()), v);
    ui.foodDay = next >= today ? null : next;
  },
  "food-add": (el) => { openAdd(el.dataset.key || foodDay(ctx()), el.dataset.meal); return false; },
  "food-ph": (el) => { openPlaceholder(el.dataset.key || foodDay(ctx()), el.dataset.meal); return false; },
  "food-edit": (el) => { openEntry(el.dataset.key, el.dataset.id); return false; },
  "food-done": (el) => { markFoodDone(el.dataset.key, el.dataset.v === "1"); return false; },
  "food-open": (el) => {
    if (daydlg.open) daydlg.close();
    const k = el.dataset.key;
    ui.foodDay = k === todayKey() ? null : k;
    keepUi();
    if (page() !== "nutrition") { pendingJump = "diary"; location.hash = "#/nutrition"; }
    else { render(); document.getElementById("diary")?.scrollIntoView({ behavior: "smooth", block: "start" }); }
    return false;
  },
  "meal-from": (el) => {
    const items = (state.raw[el.dataset.key]?.manual?.foods || []).filter((e) => e.meal === el.dataset.meal)
      .map(({ meal, time, group, id, ...rest }) => rest);
    openMeal(null, { name: "", items });
    return false;
  },
  "hist-more": () => { ui.histDays = Math.min(56, (ui.histDays || 14) + 14); },
  /* My foods */
  "lib-tab": (el) => { ui.libTab = el.dataset.v; },
  "lib-log": (el) => { openLogFood(foodDay(ctx()), el.dataset.id); return false; },
  "lib-edit": (el) => { openFood(el.dataset.id); return false; },
  "food-new": () => { openFood(null); return false; },
  "lib-fav": (el) => { updateFood(el.dataset.id, (f) => ({ ...f, favorite: !f.favorite })); return false; },
  "lib-archive": (el) => { updateFood(el.dataset.id, (f) => ({ ...f, archived: true })); toast("Archived — past diary entries are unchanged"); return false; },
  "lib-unarchive": () => {
    for (const f of state.library.foods.filter((x) => x.archived)) updateFood(f.id, (x) => ({ ...x, archived: false }));
    for (const m of state.library.meals.filter((x) => x.archived)) updateMeal(m.id, (x) => ({ ...x, archived: false }));
    return false;
  },
  "meal-new": () => { openMeal(null); return false; },
  "meal-edit": (el) => { openMeal(el.dataset.id); return false; },
  "meal-log": (el) => { openMealLog(foodDay(ctx()), el.dataset.id); return false; },
  "meal-fav": (el) => { updateMeal(el.dataset.id, (m) => ({ ...m, favorite: !m.favorite })); return false; },
  "meal-archive": (el) => { updateMeal(el.dataset.id, (m) => ({ ...m, archived: true })); toast("Meal archived"); return false; },
  "meal-dup": (el) => {
    const m = state.library.meals.find((x) => x.id === el.dataset.id);
    if (m) sheetApi.saveMeal(cleanMeal({ ...structuredClone(m), id: newId("meal_"), name: `${m.name} (copy)`, favorite: false, createdAt: undefined }));
    return false;
  },
  /* achievements & rewards */
  "next-open": () => { openPanel({ kind: "next" }); return false; },
  "ach-open": (el) => { openPanel({ kind: "badge", id: el.dataset.id }); return false; },
  "reward-new": (el) => { openPanel({ kind: "reward", ach: el.dataset.ach || null }); return false; },
  "reward-edit": (el) => { openPanel({ kind: "reward", id: el.dataset.id }); return false; },
  "reward-claim": (el) => { updateReward(el.dataset.id, (r) => ({ ...r, claimedAt: new Date().toISOString() })); return false; },
  "reward-unclaim": (el) => { updateReward(el.dataset.id, (r) => ({ ...r, claimedAt: null })); return false; },
  "reward-delete": (el) => {
    const r = state.library.rewards.find((x) => x.id === el.dataset.id);
    if (!r || !confirm(`Delete the reward “${r.name}”?`)) return false;
    state.library.rewards = state.library.rewards.filter((x) => x.id !== r.id);
    closePanel();
    commit(() => api.deleteItem("reward", r.id));
    return false;
  },
  "celebrate-view": (el) => {
    const id = el.dataset.id;
    ackUnlocks(shownUnlocks);
    celebrateEl.hidden = true;
    location.hash = "#/achievements";
    if (id) setTimeout(() => openPanel({ kind: "badge", id }), 0);
    return false;
  },
  "celebrate-dismiss": () => { ackUnlocks(shownUnlocks); celebrateEl.hidden = true; render(); return false; },
  /* workouts you add yourself */
  "workout-open": (el) => { openWorkout(el.dataset.key || todayKey()); return false; },
  "workout-edit": (el) => { openWorkout(el.dataset.key, el.dataset.id); return false; },
  "workout-type": (el) => {
    const input = panelBody.querySelector("[name=type]");
    if (input) input.value = el.dataset.v;
    for (const b of panelBody.querySelectorAll("[data-act=workout-type]")) b.classList.toggle("on", b === el);
    return false;
  },
  "workout-delete": (el) => {
    const { key, id } = el.dataset;
    const w = (state.raw[key]?.manual?.workouts || []).find((x) => x.id === id);
    if (!w || !confirm(`Delete ${workoutLine(w)} on ${fmtDay(key)}?`)) return false;
    saveWorkouts(key, (state.raw[key]?.manual?.workouts || []).filter((x) => x.id !== id));
    closePanel();
    if (daydlg.open) openDay(key);
    toast("Workout deleted");
    return false;
  },
  /* lifting */
  "lifts-open": (el) => { openLifts(el.dataset.key || todayKey()); return false; },
  "lift-photo": () => { panelBody.querySelector("[data-liftphoto]")?.click(); return false; },
  "lift-day-to": (el) => { syncLifts(); liftDraft.photoNote = { ...liftDraft.photoNote, date: null }; liftDay(el.dataset.key); return false; },
  "lift-add-ex": () => { syncLifts(); liftDraft.lifts.push({ exercise: "", sets: [{ reps: "", weight: "", unit: lastUnit() }] }); redrawPanel(); focusLast("input[name^=ex-]"); return false; },
  "lift-add-set": (el) => {
    syncLifts();
    const l = liftDraft.lifts[Number(el.dataset.i)];
    const prev = l.sets[l.sets.length - 1];
    l.sets.push(prev ? { ...prev } : { reps: "", weight: "", unit: lastUnit() });
    redrawPanel();
    return false;
  },
  "lift-del-set": (el) => { syncLifts(); liftDraft.lifts[Number(el.dataset.i)].sets.splice(Number(el.dataset.j), 1); redrawPanel(); return false; },
  "lift-del-ex": (el) => { syncLifts(); liftDraft.lifts.splice(Number(el.dataset.i), 1); redrawPanel(); return false; },
  "lift-day": (el) => {
    syncLifts();
    const v = Number(el.dataset.v);
    liftDay(v === 0 ? todayKey() : addDays(liftDraft.key, v));
    return false;
  },
  /* energy balance */
  "advice-accept": (el) => {
    const t = Number(el.dataset.v);
    const half = Math.max(50, Math.round((state.goals.kcalHigh - state.goals.kcalLow) / 2 / 25) * 25);
    if (!confirm(`Set your daily calorie target to ${t.toLocaleString("en-US")} kcal (range ${(t - half).toLocaleString("en-US")}–${(t + half).toLocaleString("en-US")})?`)) return false;
    state.goals = { ...state.goals, kcalTarget: t, kcalLow: t - half, kcalHigh: t + half };
    const { plan, ...send } = state.goals;
    commit(() => api.putGoals(send)).then(() => toast(`Calorie target set to ${t.toLocaleString("en-US")} kcal`));
    return false;
  },
  /* recovery check-in: tap a number; tap it again to clear */
  "ci-set": (el) => {
    const key = todayKey(), f = el.dataset.f, v = Number(el.dataset.v);
    leaveDemo();
    const manual = { ...(state.raw[key]?.manual || {}) };
    const ci = { ...(manual.checkin || {}) };
    if (ci[f] === v) delete ci[f]; else ci[f] = v;
    if (Object.keys(ci).length) manual.checkin = ci; else delete manual.checkin;
    setDay(key, manual);
    commit(() => api.patchDay(key, { checkin: Object.keys(ci).length ? ci : null }));
    return false;
  },
  /* portion calculator */
  "calc-add": (el) => { const r = recipeOf(el.dataset.v); const c = calcState(ui, ctx()); if (r && !c.rows.some((x) => x.id === r.id)) c.rows.push({ id: r.id, grams: r.defaultPortion }); saveCalc(ui); if (!location.hash.startsWith("#/nutrition")) location.hash = "#/nutrition"; setTimeout(() => document.getElementById("calculator")?.scrollIntoView({ behavior: "smooth", block: "start" }), 60); },
  "calc-del": (el) => { calcState(ui, ctx()).rows.splice(Number(el.dataset.i), 1); saveCalc(ui); },
  "calc-reset": () => { const c = calcState(ui, ctx()); for (const x of c.rows) x.grams = recipeOf(x.id)?.defaultPortion ?? x.grams; saveCalc(ui); },
  "calc-default": (el) => {
    const x = calcState(ui, ctx()).rows[Number(el.dataset.i)], r = recipeOf(x?.id);
    if (!r) return false;
    saveRecipe({ ...r, defaultPortion: x.grams }, `Default portion for ${r.name}: ${x.grams} g`);
  },
  "calc-log": () => {
    const c = ctx(), calc = calcState(ui, c), key = foodDay(c);
    const meal = view.querySelector('[data-calc="meal"]')?.value || calc.meal || "snacks";
    const now = new Date(), time = key === todayKey(now) ? `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}` : undefined;
    const rows = calc.rows.filter((x) => x.grams > 0);
    const group = rows.length > 1 ? { id: newId("grp_"), name: "Portion calculator" } : null;
    const entries = rows.map((x) => { const e = portionEntry(recipeOf(x.id), x.grams, meal, { time }); return e && { ...e, id: newId("f"), ...(group ? { group } : {}) }; }).filter(Boolean);
    if (!entries.length) { toast("Set a portion first"); return false; }
    sheetApi.saveEntries(key, entries);
    const at = new Date().toISOString();
    for (const x of rows) { const r = recipeOf(x.id); if (r) saveRecipe({ ...r, uses: { count: (r.uses?.count || 0) + 1, lastUsedAt: at } }); }
    toast(`Logged ${entries.length === 1 ? entries[0].name : `${entries.length} portions`} to ${dayLabel(key, todayKey())} · ${meal}`);
    return false;
  },
  "combo-save": () => {
    const rows = calcState(ui, ctx()).rows.filter((x) => x.grams > 0);
    if (!rows.length) return false;
    const name = prompt("Name this combination", rows.map((x) => recipeOf(x.id)?.name).join(" + ").slice(0, 80));
    if (!name) return false;
    const combo = cleanCombo({ name, parts: rows.map((x) => ({ recipeId: x.id, grams: x.grams })) });
    if (!combo) return false;
    leaveDemo();
    state.library.combos ||= [];
    upsert("combos", combo);
    commit(() => api.putItem("combo", combo)).then(() => toast(`Saved “${combo.name}”`));
    return false;
  },
  "combo-load": (el) => {
    const cb = (state.library.combos || []).find((x) => x.id === el.dataset.v);
    if (!cb) return false;
    calcState(ui, ctx()).rows = cb.parts.filter((p) => recipeOf(p.recipeId)).map((p) => ({ id: p.recipeId, grams: p.grams }));
    saveCalc(ui);
  },
  "combo-del": (el) => {
    const cb = (state.library.combos || []).find((x) => x.id === el.dataset.v);
    if (!cb || !confirm(`Delete the saved combination “${cb.name}”?`)) return false;
    state.library.combos = state.library.combos.filter((x) => x.id !== cb.id);
    commit(() => api.deleteItem("combo", cb.id));
    return false;
  },
  /* recipes */
  "rec-new": () => { openRecipe({ mode: "new", name: "", label: "Batch 1", defaultPortion: 300, ingredients: [blankIng()], cookedWeight: null, cookedEstimate: false, notes: "" }); return false; },
  "rec-edit": (el) => { const r = recipeOf(el.dataset.v); if (r) openRecipe(draftFrom(r, "edit")); return false; },
  "rec-batch": (el) => { const r = recipeOf(el.dataset.v); if (r) openRecipe({ ...draftFrom(r, "batch"), label: `Batch ${r.versions.length + 1}`, cookedWeight: null, cookedEstimate: false }); return false; },
  "rec-dup": (el) => { const r = recipeOf(el.dataset.v); if (r) openRecipe({ ...draftFrom(r, "new"), id: null, dup: true, name: `${r.name} (copy)`, label: "Batch 1" }); return false; },
  "rec-fav": (el) => { const r = recipeOf(el.dataset.v); if (r) saveRecipe({ ...r, favorite: !r.favorite }); return false; },
  "rec-arch": (el) => { const r = recipeOf(el.dataset.v); if (r) saveRecipe({ ...r, archived: !r.archived }, r.archived ? `Restored ${r.name}` : `Archived ${r.name} — past diary entries keep their numbers`); return false; },
  "rec-show-arch": () => { ui.recArchived = !ui.recArchived; },
  "rec-delete": () => {
    const r = recipeOf(recipeDraft?.id);
    if (!r || !confirm(`Delete ${r.name} and all its batches? Diary entries you logged from it keep their numbers.`)) return false;
    closePanel();
    state.library.recipes = state.library.recipes.filter((x) => x.id !== r.id);
    commit(() => api.deleteItem("recipe", r.id)).then(() => toast(`Deleted ${r.name}`));
    return false;
  },
  "ing-add": () => { syncRecipe(); recipeDraft.ingredients.push(blankIng()); redrawPanel(); focusLast("input[name^=in-]"); return false; },
  "ing-del": (el) => { syncRecipe(); recipeDraft.ingredients.splice(Number(el.dataset.i), 1); recipeDraft.lookup = null; redrawPanel(); return false; },
  "ing-lookup": (el) => {
    syncRecipe();
    const i = Number(el.dataset.i), name = recipeDraft.ingredients[i]?.name;
    if (!name) { toast("Type the ingredient's name first"); return false; }
    recipeDraft.lookup = { i, loading: true };
    redrawPanel();
    api.searchFood(name).then((r) => { if (recipeDraft?.lookup?.i === i) { recipeDraft.lookup = { i, results: [...(r.saved || []), ...(r.results || [])] }; redrawPanel(); } })
      .catch((e) => { if (recipeDraft?.lookup?.i === i) { recipeDraft.lookup = { i, error: e.message }; redrawPanel(); } });
    return false;
  },
  "ing-pick": (el) => {
    syncRecipe();
    const i = Number(el.dataset.i), f = recipeDraft.lookup?.results?.[Number(el.dataset.j)];
    const g = recipeDraft.ingredients[i];
    if (!f || !g) return false;
    g.basis = { name: f.name, serving: f.serving, nutrients: f.nutrients, portions: f.portions || [], source: f.source };
    if (!(g.amount > 0)) { g.amount = f.serving?.grams ? 100 : f.serving?.amount || 1; g.unit = f.serving?.grams ? "g" : ["cup", "tbsp", "tsp", "piece", "ml", "oz"].includes(f.serving?.unit) ? f.serving.unit : "g"; }
    const v = scaleIngredient(g);
    if (v) Object.assign(g, v, { estimate: f.source?.kind === "estimate" });
    else toast(`Can't convert ${g.unit} for this food — use g or oz`);
    recipeDraft.lookup = null;
    redrawPanel();
    return false;
  },
  "ing-look-close": () => { syncRecipe(); recipeDraft.lookup = null; redrawPanel(); return false; },
  "grocery-open": () => {
    groceryPicks = {};
    for (const x of calcState(ui, ctx()).rows) groceryPicks[x.id] = 1;
    openPanel({ kind: "grocery" });
    return false;
  },
  "grocery-copy": () => {
    const text = groceryText(ctx(), groceryPicks, groceryHave);
    navigator.clipboard?.writeText(text).then(() => toast("Copied — paste it into your notes"), () => toast("Couldn't copy — select the list instead"));
    return false;
  },
  /* forecast */
  "fc-view": (el) => { ui.fcView = el.dataset.v; },
  "fc-span": (el) => { ui.fcSpan = Number(el.dataset.v); },
  "fc-reset": () => { ui.fc = {}; },
  /* body composition */
  "meas-open": (el) => { openMeasure(el.dataset.key); return false; },
  "meas-pick": (el) => { ui.measure = el.dataset.v; },
  "meas-unit": () => { saveUnit(state.goals.lengthUnit === "cm" ? "in" : "cm"); return false; },
  "meas-clear": () => {
    const key = panel.key;
    if (!confirm(`Clear the measurements and body-fat reading logged on ${fmtDay(key)}?`)) return false;
    closePanel();
    saveBody(key, { meas: null, bodyFat: null, bodyFatMethod: null });
    return false;
  },
  "bf-del": (el) => {
    const key = el.dataset.key;
    if (!confirm(`Delete the body-fat reading from ${fmtDay(key)}?`)) return false;
    saveBody(key, { bodyFat: null, bodyFatMethod: null });
    return false;
  },
  "photo-open": (el) => {
    const album = ALBUMS[el.dataset.album] ? el.dataset.album : "body";
    const pose = el.dataset.pose || photoUi(ui, album).pose;
    photoDraft = { date: el.dataset.key || todayKey(), album, pose: ALBUMS[album].poses.includes(pose) ? pose : ALBUMS[album].poses[0] };
    openPanel({ kind: "photo" });
    return false;
  },
  "photo-pose": (el) => { const a = el.dataset.album || "body"; setPhotoUi(ui, a, "pose", el.dataset.v); setPhotoUi(ui, a, "A", null); setPhotoUi(ui, a, "B", null); },
  "photo-mode": (el) => { setPhotoUi(ui, el.dataset.album || "body", "mode", el.dataset.v); },
  "photo-del": (el) => {
    if (!confirm("Delete this photo? It can't be undone.")) return false;
    const id = el.dataset.v;
    state.photos = (state.photos || []).filter((p) => p.id !== id);
    render();
    api.deletePhoto(id).catch(failed);
    return false;
  },
  /* strength */
  liftex: (el) => { ui.liftEx = el.dataset.v; },
  "lift-all": () => { ui.liftAll = !ui.liftAll; },
  "advice-dismiss": (el) => {
    ui.adviceDismissed = Number(el.dataset.v);
    try { localStorage.setItem("ash-health-advice-dismissed", String(ui.adviceDismissed)); } catch { /* this browser only */ }
    toast("Kept your current target. It'll only suggest again if the numbers change meaningfully.");
  },
  /* notifications */
  "notif-filter": (el) => { ui.notifFilter = el.dataset.v; },
  "notif-snooze": (el) => { state.notifs.items = state.notifs.items.filter((i) => i.id !== el.dataset.v); render(); toast("Snoozed until tomorrow"); api.notifSnooze([el.dataset.v], 24).then((n) => { state.notifs = n; render(); }).catch(failed); },
  "notif-history": () => { if (!state.notifHistory) api.notifHistory().then((r) => { state.notifHistory = r.items; render(); }).catch(failed); },
  "notif-dismiss": (el) => { state.notifs.items = state.notifs.items.filter((i) => i.id !== el.dataset.v); api.notifDismiss([el.dataset.v]).then((n) => { state.notifs = n; }).catch(failed); },
  "notif-clear": () => { state.notifs.items = state.notifs.items.filter((i) => !i.readAt || ui.notifFresh?.has(i.id)); api.notifDismiss("read").then(() => reload()).catch(failed); },
  "notif-clear-all": () => {
    if (!confirm("Dismiss every notification? They're removed from the list.")) return false;
    state.notifs.items = [];
    api.notifDismiss("all").then(() => reload()).catch(failed);
  },
  "notif-check": async (el) => {
    el.disabled = true;
    const n = await api.notifCheck().catch(failed);
    if (n) { state.notifs = n; toast(n.unread ? `${n.unread} new` : "Nothing new"); }
    render();
  },
  "notif-open": (el) => { location.hash = el.getAttribute("href"); return false; },
  "push-on": async () => {
    try { await pushOn(); toast("Notifications on for this device"); } catch (e) { alert(e.message); }
    await checkPushHere(); await reload();
  },
  "push-off": async () => { await pushOff().catch(() => {}); toast("Turned off on this device"); await checkPushHere(); await reload(); },
  "push-test": async () => {
    const r = await api.pushTest().catch(failed);
    if (r) toast(r.sent ? "Test sent — it should appear in a few seconds" : "No device took it — try turning notifications off and on again");
  },
  /* grooming */
  "groom-day": (el) => {
    const v = Number(el.dataset.v), today = todayKey();
    const cur = groomDayOf(ctx());
    const next = v === 0 ? today : gAdd(cur, v);
    ui.groomDay = next >= today ? null : next < gAdd(today, -GROOM_BACK) ? cur : next;
    ui.groomOpen = {};
  },
  "groom-pick": (el) => {
    ui.groomDay = el.dataset.key >= todayKey() ? null : el.dataset.key;
    ui.groomOpen = {};
    setTimeout(() => document.getElementById("routine")?.scrollIntoView({ behavior: "smooth", block: "start" }), 30);
  },
  "groom-sec": (el) => {
    const id = el.dataset.v;
    ui.groomOpen = { ...ui.groomOpen, [id]: el.getAttribute("aria-expanded") !== "true" };
  },
  "groom-tick": (el) => {
    const { key, v: id } = el.dataset;
    if (groomEntry(key, id) !== true) popAfterDraw(`[data-act="groom-tick"][data-v="${id}"][data-key="${key}"]`, ".gi");
    saveGroom(key, id, groomEntry(key, id) === true ? null : true);
    return false;
  },
  "groom-time": (el) => {
    const { key, v: id } = el.dataset;
    const times = [...(groomEntry(key, id)?.times || [])];
    const t = nowHM();
    if (!times.includes(t)) times.push(t);
    saveGroom(key, id, { times: times.sort() });
    return false;
  },
  "groom-time-del": (el) => {
    const { key, v: id, t } = el.dataset;
    const times = (groomEntry(key, id)?.times || []).filter((x) => x !== t);
    saveGroom(key, id, times.length ? { times } : null);
    return false;
  },
  // the styling picker: open it, then tick what you used (kept in history, never scored)
  "groom-pickopen": (el) => { const id = el.dataset.v; ui.groomPickOpen = { ...ui.groomPickOpen, [id]: el.getAttribute("aria-expanded") !== "true" }; },
  "groom-use": (el) => {
    const { key, v: id, p } = el.dataset;
    const e = groomEntry(key, id);
    const used = Array.isArray(e?.used) ? e.used.filter((x) => x !== p) : [];
    if (!(e?.used || []).includes(p)) used.push(p);
    saveGroom(key, id, used.length ? { used } : null);
    return false;
  },
  // overnight care: put in at bedtime, taken out the next morning — both saved on the night it started
  "groom-night": (el) => {
    const { key, v: id, which } = el.dataset;
    const e = groomEntry(key, id);
    const cur = e && typeof e === "object" && typeof e.skip !== "string" ? { start: e.start, end: e.end } : {};
    cur[which === "end" ? "end" : "start"] = nowHM();
    if (!cur.start) delete cur.start;
    if (!cur.end) delete cur.end;
    saveGroom(key, id, cur);
    if (which === "end") toast("Saved to the night it started");
    return false;
  },
  "groom-clear": (el) => { saveGroom(el.dataset.key, el.dataset.v, null); return false; },
  "groom-skip": (el) => { groomDraft = { id: el.dataset.v, key: el.dataset.key }; openPanel({ kind: "groomskip" }); return false; },
  "groom-unskip": (el) => { saveGroom(el.dataset.key, el.dataset.v, null); return false; },
  "groom-reason": (el) => {
    const input = el.closest("form")?.elements.reason;
    if (input) { input.value = el.dataset.v; input.focus(); }
    return false;
  },
  "groom-cycle-start": (el) => {
    const today = todayKey();
    editItem(el.dataset.v, (x) => ({ ...x, cycles: [...(x.cycles || []).filter((c) => c.start !== today), { start: today, stop: "" }] }));
    toast("Cycle started — it's on tonight's checklist");
    return false;
  },
  "groom-cycle-stop": (el) => {
    if (!confirm("Stop this treatment cycle? What you've done stays in your history.")) return false;
    const today = todayKey();
    editItem(el.dataset.v, (x) => ({ ...x, cycles: (x.cycles || []).map((c, i, a) => (i === a.length - 1 && !c.stop ? { ...c, stop: today } : c)) }));
    return false;
  },
  "groom-cal": (el) => { const v = Number(el.dataset.v); ui.groomCal = v === 0 ? 0 : Math.min(0, (ui.groomCal || 0) + v); },
  "groom-editor": () => { ui.groomEditOpen = !ui.groomEditOpen; },
  "groom-edit": (el) => { groomDraft = { id: el.dataset.v }; openPanel({ kind: "groomitem" }); return false; },
  "groom-add": (el) => { groomDraft = { section: el.dataset.v }; openPanel({ kind: "groomitem" }); return false; },
  "groom-move": (el) => { saveRoutine(moveItem(routineOf(ctx()), el.dataset.v, Number(el.dataset.dir), todayKey())); return false; },
  "groom-onoff": (el) => {
    const today = todayKey();
    editItem(el.dataset.v, (x) => (isOffNow(x, today) ? resumeItem(x, today) : pauseItem(x, today)));
    return false;
  },
  "groom-remove": (el) => {
    const item = routineOf(ctx()).items.find((x) => x.id === el.dataset.v);
    if (!item || !confirm(`Remove "${item.name}" from your routine? Days you've already logged keep it.`)) return false;
    saveRoutine(removeItem(routineOf(ctx()), item.id, todayKey()));
    closePanel();
    return false;
  },
  "product-open": (el) => { productDraft = { id: el.dataset.v || null, category: el.dataset.cat || null }; openPanel({ kind: "product" }); return false; },
  "product-replaced": (el) => {
    const p = (state.library.products || []).find((x) => x.id === el.dataset.v);
    if (!p) return false;
    saveProduct({ ...p, replacedOn: todayKey(), replaceOn: undefined });
    toast(`${p.replaceWhat ? `${p.replaceWhat[0].toUpperCase()}${p.replaceWhat.slice(1)}` : p.name} replaced today`);
    return false;
  },
  "product-del": (el) => {
    const p = (state.library.products || []).find((x) => x.id === el.dataset.v);
    if (!p || !confirm(`Delete ${p.name} from your products?`)) return false;
    state.library.products = state.library.products.filter((x) => x.id !== p.id);
    closePanel();
    commit(() => api.deleteItem("product", p.id));
    return false;
  },

  /* hydration */
  "water-add": (el) => {
    const key = el.dataset.key || todayKey();
    const ml = Math.round(Number(el.dataset.ml));
    if (!(ml > 0)) return false;
    const tag = drinkTag(el.dataset.drink);
    saveDrink(key, "water", drinkId(), { t: key === todayKey() ? nowHM() : "12:00", ml, ...tag });
    const unit = hydrationOf(state.goals).unit;
    toast(`Added ${tag.name ? `${tag.name} · ` : ""}${unit === "oz" ? `${Math.round(ml / 29.5735)} fl oz` : `${ml} ml`}`);
    return false;
  },
  "water-edit": (el) => { hydDraft = { key: el.dataset.key, id: el.dataset.v }; openPanel({ kind: "water" }); return false; },
  "water-del": (el) => { saveDrink(el.dataset.key, "water", el.dataset.v, null); closePanel(); return false; },
  "lytes-open": (el) => { hydDraft = { key: el.dataset.key || todayKey(), id: el.dataset.v || null }; openPanel({ kind: "lytes" }); return false; },
  "lytes-del": (el) => { saveDrink(el.dataset.key, "lytes", el.dataset.v, null); closePanel(); return false; },
  "daytype-set": (el) => {
    const key = el.dataset.key, v = el.dataset.v || null;
    leaveDemo();
    const manual = { ...(state.raw[key]?.manual || {}) };
    if (v) manual.dayType = v; else delete manual.dayType;
    setDay(key, manual);
    commit(() => api.patchDay(key, { dayType: v }));
    return false;
  },
  "hyd-day": (el) => {
    const v = Number(el.dataset.v), today = todayKey();
    const cur = hydDayOf(ctx());
    const next = v === 0 ? today : gAdd(cur, v);
    ui.hydDay = next >= today ? null : next < gAdd(today, -HYD_BACK) ? cur : next;
  },
  "read-start": () => { saveTimer({ startedAt: Date.now(), acc: 0, running: true, format: lastReadFormat(), book: null }); },
  "read-pause": () => { const t = ui.readTimer; if (t?.running) saveTimer({ ...t, acc: timerMs(t), startedAt: null, running: false }); },
  "read-resume": () => { const t = ui.readTimer; if (t && !t.running) saveTimer({ ...t, startedAt: Date.now(), running: true }); },
  "read-stop": () => {
    const t = ui.readTimer;
    if (!t) return false;
    readDraft = { key: todayKey(), prefill: { min: timerMinutes(timerMs(t)), format: t.format, book: t.book, t: nowHM() }, fromTimer: true };
    openPanel({ kind: "readsession" });
    return false;
  },
  "read-discard": () => { if (confirm("Discard this timer without logging it?")) saveTimer(null); },
  "read-quick": (el) => {
    const m = Number(el.dataset.v);
    saveSession(todayKey(), drinkId().replace(/^w/, "r"), { min: m, format: lastReadFormat(), t: nowHM() });
    toast(`Logged ${m} minutes of reading`);
    return false;
  },
  "read-edit": (el) => { readDraft = { key: el.dataset.key, id: el.dataset.v }; openPanel({ kind: "readsession" }); return false; },
  "read-del": (el) => { saveSession(el.dataset.key, el.dataset.v, null); closePanel(); return false; },
  "read-day": (el) => {
    const v = Number(el.dataset.v), today = todayKey();
    const cur = readDayOf(ctx());
    const next = v === 0 ? today : gAdd(cur, v);
    ui.readDay = next >= today ? null : next < gAdd(today, -READ_BACK) ? cur : next;
  },
  "read-range": (el) => { ui.readRange = ["month", "year"].includes(el.dataset.v) ? el.dataset.v : "week"; },
  "book-open": (el) => { bookDraft = { id: el.dataset.v || null }; openPanel({ kind: "book" }); return false; },
  "book-del": (el) => {
    const b = (state.library.books || []).find((x) => x.id === el.dataset.v);
    if (!b || !confirm(`Delete "${b.title}" from your library? Sessions logged with it keep their minutes.`)) return false;
    state.library.books = state.library.books.filter((x) => x.id !== b.id);
    closePanel();
    commit(() => api.deleteItem("book", b.id));
    if (b.cover) api.deletePhoto(b.cover).catch(() => {});
    return false;
  },
  "steps-day": (el) => {
    const v = Number(el.dataset.v), today = todayKey();
    const cur = stepsDayOf(ctx());
    const next = v === 0 ? today : gAdd(cur, v);
    ui.stepsDay = next >= today ? null : next < gAdd(today, -STEPS_BACK) ? cur : next;
  },
  "steps-range": (el) => { ui.stepsRange = ["month", "year"].includes(el.dataset.v) ? el.dataset.v : "week"; },
  "steps-settings": () => { ui.stepsSettingsOpen = !ui.stepsSettingsOpen; },
  "steps-preset": (el) => { setStepTarget(el.dataset.b, Number(el.dataset.v), el.dataset.key); toast(`Target set to ${Number(el.dataset.v).toLocaleString("en-US")} from today`); return false; },
  "steps-clear": (el) => { saveBody(el.dataset.key, { steps: null }); return false; },
  "hyd-range": (el) => { ui.hydRange = el.dataset.v === "month" ? "month" : "week"; },
  "hyd-settings": () => { ui.hydSettingsOpen = !ui.hydSettingsOpen; },

  /* supplements */
  "supp-toggle": (el) => {
    const key = el.dataset.key, id = el.dataset.v;
    leaveDemo();
    const manual = state.raw[key]?.manual || {};
    const v = taken(manual, id) === true ? null : true;
    setDay(key, applyCheckoff(manual, id, v));
    commit(() => api.patchDay(key, checkoff(id, v)));
    return false;
  },
  "supp-pause": (el) => {
    const list = suppEdits();
    const s = list.find((x) => x.id === el.dataset.v);
    if (!s) return false;
    saveSupplements(list.map((x) => (x === s ? pauseSupp(x, todayKey()) : x)));
    toast(`${s.name} paused — off Today until you resume it`);
    return false;
  },
  "supp-resume": (el) => {
    const list = suppEdits();
    const s = list.find((x) => x.id === el.dataset.v);
    if (!s) return false;
    saveSupplements(list.map((x) => (x === s ? resumeSupp(x, todayKey()) : x)));
    toast(`${s.name} is back on Today`);
    return false;
  },
  "supp-delete": (el) => {
    const list = suppEdits();
    const s = list.find((x) => x.id === el.dataset.v);
    if (!s || !confirm(`Delete ${s.name} for good? It also drops out of your past days' Supplements goal. To stop it for now and keep its history, leave it paused instead.`)) return false;
    saveSupplements(list.filter((x) => x !== s));
    return false;
  },
  "lift-repeat": (el) => {
    syncLifts();
    const src = state.days[el.dataset.key]?.lifts || [];
    liftDraft.beforeCopy = structuredClone(liftDraft.lifts);
    // empty rows give way; anything already in the form stays above the copy
    liftDraft.lifts = [...liftDraft.lifts.filter((l) => liftTyped({ lifts: [l] })), ...copyLifts(src)];
    liftDraft.copiedFrom = el.dataset.key;
    redrawPanel();
    return false;
  },
  "lift-repeat-open": (el) => { openLifts(todayKey()); return ACTS["lift-repeat"](el); },
  "lift-repeat-undo": () => {
    liftDraft.lifts = liftDraft.beforeCopy || liftDraft.lifts;
    delete liftDraft.beforeCopy;
    delete liftDraft.copiedFrom;
    redrawPanel();
    return false;
  },
  "lift-last": (el) => {
    syncLifts();
    const l = liftDraft.lifts[Number(el.dataset.i)];
    const last = l && lastTime(state.days, l.exercise, liftDraft.key);
    if (last) l.sets = copyLifts([{ exercise: l.exercise, sets: last.sets }])[0].sets;
    redrawPanel();
    return false;
  },
  "lift-keep": () => { syncLifts(); liftDraft.key = liftDraft.from; redrawPanel(); return false; },
  "lift-view": () => {
    syncLifts();
    if (liftDirty(state.raw, liftDraft) && !confirm(`Drop what's in the form and open ${fmtDay(liftDraft.key)}'s lifts?`)) return false;
    openLifts(liftDraft.key);
    return false;
  },
  "lift-clear": () => {
    if (!confirm(`Clear every lift logged on ${fmtDay(liftDraft.key)}?`)) return false;
    saveLifts([]);
    return false;
  },
  /* settings */
  "plan-clear": async () => {
    if (!confirm("Remove your training plan? Training Consistency badges pause until you set one again.")) return;
    await api.putPlan(null).catch(failed);
    state.savedPlan = null;
    state.plan = state.demo ? DEMO_PLAN : null;
    state.goals = { ...state.goals, plan: state.plan };
    render();
  },
  "foodkey-clear": async (el) => {
    await api.putFoodApis({ [el.dataset.k]: "" }).catch(failed);
    await reload();
    flash("#sec-food", "Removed");
  },
  "food-test": async (el) => {
    const out = document.querySelector(`[data-test="${el.dataset.v}"]`);
    if (out) { out.textContent = "Testing…"; out.className = "testres"; }
    try {
      const r = await api.testFoodApi(el.dataset.v);
      if (out) { out.textContent = r.message; out.className = `testres ${r.ok ? "ok" : "bad"}`; }
    } catch (err) {
      if (out) { out.textContent = err.message; out.className = "testres bad"; }
    }
  },
  "tiers-reset": async () => {
    if (!confirm("Put every tier threshold back to its default?")) return;
    const r = await api.putTiers({}).catch(failed);
    if (!r) return;
    state.achievements.tiers = r.tiers;
    render();
    flash("#sec-achievements", "Back to defaults");
  },
  export: () => {
    if (state.demo && !state.hasReal) { alert("Nothing to export yet: these are sample records."); return false; }
    download(exportDoc(), `ash-health-${todayKey()}.json`);
    return false;
  },
  "export-sealed": () => {
    if (state.demo && !state.hasReal) { alert("Nothing to export yet: these are sample records."); return false; }
    import("./hq/authui.js").then((m) => m.downloadSealed()).then((ok) => { if (ok) toast("Encrypted copy downloaded"); }).catch(failed);
    return false;
  },
  "backup-sealed": (el) => {
    import("./hq/authui.js").then((m) => m.downloadSealed(el.dataset.id)).then((ok) => { if (ok) toast("Encrypted backup downloaded"); }).catch(failed);
    return false;
  },
  "backup-verify": async (el) => {
    el.disabled = true;
    const r = await api.verifyBackup(el.dataset.id).catch(failed);
    el.disabled = false;
    if (!r) return false;
    alert(`${r.ok ? "This backup checks out." : "This backup has a problem."}\n\n${r.checks.map((c) => `${c.ok ? "✓" : "✗"} ${c.name}: ${c.detail}`).join("\n")}`);
    return false;
  },
  /* backups & recovery */
  "backup-now": async () => {
    const r = await api.backupNow().catch(failed);
    if (!r) return;
    await reload();
    toast(r.snapshot ? "Backed up" : r.skipped === "empty" ? "Nothing to back up yet" : "Already backed up — nothing changed since the last one");
  },
  "backup-every": async (el) => {
    await api.setBackupEvery(Number(el.dataset.v)).catch(failed);
    await reload();
  },
  // restores open Data protection's dialog: a preview, keep-newer or replace, and the typed word (js/hq/dataprotect.js)
  "backup-restore": (el) => R.acts["dp-restore"](el),
  "recover-copy": async () => {
    const copy = state.localCopy || (await loadCopy());
    if (!copy?.doc) return;
    const holds = holdsText({ days: copy.days, records: copy.records ?? copy.foods ?? 0 });
    const left = copy.omitted?.length ? `\n\nIt doesn't include ${copy.omitted.map((g) => SENSITIVE_GROUPS[g] || g).join(", ").toLowerCase()}: those were kept out of this browser for privacy. Restore them from a server backup or the Google Sheet if you have one.` : "";
    if (!confirm(`Put back this browser's copy from ${new Date(copy.savedAt).toLocaleString()} (${holds})?${left}`)) return;
    const r = await api.importAll(copy.doc).catch(failed);
    if (!r) return;
    state.localCopy = null;
    await reload();
    toast(`Restored ${holdsText({ days: r.days, records: r.items })} from this browser's copy`);
  },
  "copy-download": async () => {
    const copy = await loadCopy();
    if (copy?.doc) download(copy.doc, `ash-health-browser-copy-${copy.savedAt.slice(0, 10)}.json`);
  },
  "copy-forget": async () => {
    if (!confirm("Delete the recovery copy kept in this browser? The site's own backups aren't affected.")) return;
    await forgetCopy();
    state.copyInfo = null;
    state.localCopy = null;
    render();
  },
};

document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-act]");
  if (!el || el.disabled) return;
  const fn = ACTS[el.dataset.act];
  if (!fn) return;
  e.preventDefault();
  const r = fn(el);
  if (r === false || r instanceof Promise || el.dataset.act === "log") return;
  keepUi();
  render();
});

function copy(text, el) {
  const done = () => {
    const before = el.innerHTML;
    el.classList.add("done");
    if (!el.classList.contains("ib")) el.textContent = "Copied";
    el.title = "Copied";
    setTimeout(() => { el.innerHTML = before; el.classList.remove("done"); }, 1400);
  };
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(done, () => prompt("Copy this:", text));
  else prompt("Copy this:", text);
}

function failed(err) {
  if (err?.sample) { toast(err.message); return; } // exploring samples: refused before it left the page, not an error
  if (err?.message !== "Signed out") alert(err?.message || "Something went wrong");
}

const toastEl = document.getElementById("toast");
let toastTimer;
/** A short notice. `action`: { label, run } adds one button (Undo), and the notice stays a little longer. */
const TOAST_OK = /^(Done|Kept|Marked|Sorted)\b|(^|\s)(saved|added|recorded|linked|updated|created|moved|copied|imported|restored|logged|applied|confirmed|scheduled|categori[sz]ed|matched|archived|completed|paid)\b/i;
const TOAST_NO = /\b(couldn'?t|could not|can'?t|cannot|not|nothing|no|failed|error|isn'?t|wasn'?t|didn'?t)\b/i;
function toast(msg, action) {
  toastEl.textContent = msg;
  // a change that landed gets a check that draws itself (no icon for questions or warnings)
  toastEl.classList.toggle("ok", TOAST_OK.test(String(msg)) && !TOAST_NO.test(String(msg)));
  if (toastEl.classList.contains("ok")) toastEl.insertAdjacentHTML("afterbegin", '<svg class="tk" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="9"/><path d="M5.8 10.4l2.8 2.8 5.6-6"/></svg>');
  if (action?.label && typeof action.run === "function") {
    const b = document.createElement("button");
    b.type = "button"; b.className = "toast-act"; b.textContent = action.label;
    b.addEventListener("click", () => { toastEl.hidden = true; action.run(); }, { once: true });
    toastEl.append(" ", b);
  }
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.hidden = true; }, action ? 7000 : 2600);
}

/** Fetch again and redraw — after a settings change the server has the final word. */
async function reload() {
  try { await refresh(); } catch (err) { failed(err); }
  render();
}

let pendingJump = null;
document.addEventListener("click", (e) => {
  const a = e.target.closest("a[data-jump]");
  if (a) pendingJump = a.dataset.jump;
});
addEventListener("hashchange", async () => {
  if (panel && paneldlg.open) closePanel();
  closeSheet();
  // Settings shows live status (last sync, token use), so it always fetches fresh.
  const to = page(), from = drawnPage;
  if (to === "settings") { scrollTo(0, 0); await reload(); }
  // a different page cross-fades in (View Transitions where supported); the same page with new parameters just redraws
  else if (from && from !== to) await pageTransition(() => { scrollTo(0, 0); render(); });
  else { scrollTo(0, 0); render(); }
  if (pendingJump) {
    document.getElementById(pendingJump)?.scrollIntoView({ block: "start" });
    pendingJump = null;
  }
});

/* ── the log dialog ────────────────────────────────────────────────────── */

const dlg = document.getElementById("log");
const form = document.getElementById("logform");
const NUMS = ["weight", "kcal", "protein", "carbs", "fat", "fiber", "steps", "activeKcal", "exerciseMin"];
/** Day fields edited elsewhere, which saving the day dialog leaves as they are. */
const KEPT_ON_SAVE = ["foods", "lifts", "workouts", "meas", "bodyFat", "bodyFatMethod", "checkin", "groom", "look", "water", "lytes", "dayType", "reading"];
const APPLE_OK = ["weight", "steps", "activeKcal", "exerciseMin"];

/**
 * The Log sheet: weight, sleep, food, supplements and training for one day, each with
 * a line saying where it stands. It edits only what you logged; Apple's value for a
 * field shows as its placeholder. The food diary, lifts, workouts and everything else
 * logged elsewhere are kept as they are.
 */
let logDirty = false;
function openLog(key) {
  form.reset();
  form.elements.date.value = key;
  form.elements.date.max = todayKey();
  fillLog(key);
  dlg.showModal();
}

function fillLog(key) {
  const manual = state.raw[key]?.manual || {};
  const resolved = state.days[key] || { src: {} };
  for (const n of NUMS) {
    const el = form.elements[n];
    el.value = manual[n] ?? "";
    const other = APPLE_OK.includes(n) && resolved.src?.[n] && resolved.src[n] !== "manual" ? resolved[n] : null;
    el.placeholder = other != null ? `Apple: ${Number(other).toLocaleString("en-US")}` : "";
  }
  // Weight: the number to beat shows faintly in the box; where it came from shows beside the label.
  const wEl = form.elements.weight;
  if (wEl.placeholder) {
    wEl.placeholder = wEl.placeholder.replace(/^Apple: /, "");
    logWeightHint = `Apple: ${wEl.placeholder} lb`;
  } else {
    const last = Object.keys(state.days).filter((k) => k < key && state.days[k]?.weight != null).sort().at(-1);
    wEl.placeholder = last ? String(state.days[last].weight) : "";
    logWeightHint = last ? `Last: ${state.days[last].weight} lb` : "Not logged";
  }
  form.elements.bed.value = manual.bed ?? "";
  form.elements.wake.value = manual.wake ?? "";
  form.elements.workout.checked = manual.workout === true;
  const supps = shownOn(state.goals.supplements || DEFAULT_SUPPLEMENTS, manual, key);
  document.getElementById("supplist").innerHTML = supps.map((s) => `<label class="lpill"><input type="checkbox" name="supp" value="${s.id}"${taken(manual, s.id) === true ? " checked" : ""}><span>${esc(suppLabel(s))}</span></label>`).join("")
    || `<p class="lnote">Nothing on your list. Add what you take in Settings → Supplements.</p>`;
  form.elements.foodDone.checked = manual.foodDone === true;
  const diary = dayFood({ foods: manual.foods });
  document.getElementById("foodnote").textContent = diary.entries.length
    ? `In your diary: ${diary.entries.length} item${diary.entries.length === 1 ? "" : "s"} · ${fmtNum(diary.totals.kcal)} kcal · ${fmtNum(diary.totals.protein)} g protein`
    : "Nothing in the food diary for this day yet.";
  logDiary = diary.totals;
  document.getElementById("foodtotals").open = FOOD_NUMS.some((n) => manual[n] != null);
  document.getElementById("applefix").open = ["steps", "activeKcal", "exerciseMin"].some((n) => manual[n] != null);
  const ws = resolved.workouts || [];
  document.getElementById("workouthint").textContent = ws.filter((w) => w.type).map((w) => workoutLine(w)).join("\n");
  logWorkouts = ws.length;
  const today = todayKey();
  dlg.querySelector(".dlg-day").textContent = key === today ? `Today · ${fmtDay(key)}` : key === addDays(today, -1) ? `Yesterday · ${fmtDay(key)}` : fmtDay(key);
  dlg.querySelector('[data-logday="1"]').disabled = key >= today;
  dlg.querySelector("#logdelete").hidden = !Object.keys(manual).length || state.demo;
  logDirty = false;
  macroHint();
  logStatus();
}

const FOOD_NUMS = ["kcal", "protein", "carbs", "fat", "fiber"];
let logDiary = {};
let logWeightHint = "Not logged";
let logWorkouts = 0;
const fmtNum = (v) => (v == null ? "0" : Math.round(v).toLocaleString("en-US"));

/** Each section's line, from what's in the form right now. */
function logStatus() {
  const val = (n) => form.elements[n].value.trim();
  const set = (sec, text, has) => {
    const el = dlg.querySelector(`.lsec[data-sec="${sec}"]`);
    el.querySelector(".lst").textContent = text;
    el.classList.toggle("has", !!has);
  };
  const w = val("weight");
  set("weight", w ? `${w} lb` : logWeightHint, !!w);
  const bed = val("bed"), wake = val("wake");
  let sleep = null;
  if (bed && wake) {
    const toM = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
    sleep = (toM(wake) - toM(bed) + 1440) % 1440 || 1440;
  }
  set("sleep", sleep ? fmtDur(sleep) : bed || wake ? "Add both times" : "Not logged", !!sleep);
  const typed = Number(val("kcal")) || 0;
  const kcal = (logDiary.kcal || 0) + typed;
  const done = form.elements.foodDone.checked;
  set("food", kcal ? `${fmtNum(kcal)} kcal${done ? " · done" : ""}` : done ? "Done" : "Not logged", kcal > 0 || done);
  const boxes = [...form.querySelectorAll("input[name=supp]")];
  const took = boxes.filter((b) => b.checked).length;
  set("supps", boxes.length ? `${took} of ${boxes.length}` : "None", boxes.length > 0 && took === boxes.length);
  const wo = form.elements.workout.checked;
  set("training", wo ? "Worked out" : logWorkouts ? `${logWorkouts} workout${logWorkouts === 1 ? "" : "s"}` : "Not logged", wo || logWorkouts > 0);
}

function macroHint() {
  const v = (n) => Number(form.elements[n].value) || 0;
  const k = v("protein") * 4 + v("carbs") * 4 + v("fat") * 9;
  const el = document.getElementById("macrohint");
  el.innerHTML = k ? `Macros add up to <b>${k.toLocaleString("en-US")}</b> kcal <button type="button" class="linkbtn" id="usemacros">use it</button>` : "";
}

form.addEventListener("input", (e) => {
  if (e.target.name === "date") return;
  logDirty = true;
  if (["protein", "carbs", "fat"].includes(e.target.name)) macroHint();
  logStatus();
});
form.addEventListener("change", (e) => {
  if (e.target.name === "date") return;
  logDirty = true;
  logStatus();
});
form.elements.date.addEventListener("change", () => {
  if (form.elements.date.value) fillLog(form.elements.date.value);
});
// Tapping the date opens the calendar (the input itself is invisible, laid over the date).
form.elements.date.addEventListener("click", (e) => { try { e.target.showPicker(); } catch { /* not supported: the browser opens its own */ } });
dlg.addEventListener("click", (e) => {
  if (e.target.id === "usemacros") {
    const v = (n) => Number(form.elements[n].value) || 0;
    form.elements.kcal.value = v("protein") * 4 + v("carbs") * 4 + v("fat") * 9;
    logDirty = true;
    logStatus();
  }
  const day = e.target.closest("[data-logday]");
  if (day) {
    if (logDirty && !confirm("Switch days without saving what you typed?")) return;
    const next = addDays(form.elements.date.value || todayKey(), Number(day.dataset.logday));
    if (next > todayKey()) return;
    form.reset();
    form.elements.date.value = next;
    fillLog(next);
    return;
  }
  // Add food / Add a workout: keep what's typed, then go there.
  const then = e.target.closest("[data-then]");
  if (then) {
    const key = form.elements.date.value || todayKey();
    if (logDirty) saveLog();
    dlg.close();
    if (then.dataset.then === "food") openAdd(key);
    else openWorkout(key);
    return;
  }
  if (e.target === dlg || e.target.closest("[data-close]")) dlg.close();
});

function setDay(key, manual) {
  state.raw[key] = { apple: {}, ...(state.raw[key] || {}), manual };
  const next = addDays(key, 1);
  state.days[key] = resolveDay(applyDayBoundary({ [key]: state.raw[key], ...(state.raw[next] ? { [next]: state.raw[next] } : {}) }, getDayStart())[key], key);
}

function saveLog() {
  const key = form.elements.date.value;
  if (!key) return false;
  leaveDemo();
  const isToday = key === todayKey();
  const m = {};
  for (const n of NUMS) {
    const raw = form.elements[n].value.trim();
    if (raw !== "") m[n] = n === "weight" ? Math.round(Number(raw) * 10) / 10 : Math.round(Number(raw));
  }
  const bed = form.elements.bed.value, wake = form.elements.wake.value;
  if (bed && wake) { m.bed = bed; m.wake = wake; }
  // An unticked box on a past day is a "no"; on today it just means "not yet".
  const tick = (name) => (form.elements[name].checked ? true : isToday ? undefined : false);
  const w = tick("workout");
  if (w !== undefined) m.workout = w;
  // Supplements the same way — though one that wasn't on your list yet that day is never a "no".
  const list = state.goals.supplements || DEFAULT_SUPPLEMENTS;
  let withSupps = m;
  for (const box of form.querySelectorAll("input[name=supp]")) {
    const due = dueOn(list.filter((s) => s.id === box.value), key).length > 0;
    const v = box.checked ? true : isToday || !due ? undefined : false;
    withSupps = applyCheckoff(withSupps, box.value, v);
  }
  Object.assign(m, withSupps);
  if (form.elements.foodDone.checked) m.foodDone = true;
  // The dialog edits the day's totals; everything it doesn't edit stays — the diary, lifts, workouts,
  // measurements, body fat, the recovery check-in, grooming (the server keeps them too).
  const prev = state.raw[key]?.manual || {};
  const send = { ...m };
  for (const k of KEPT_ON_SAVE) if (prev[k] != null) m[k] = prev[k];
  setDay(key, m);
  logDirty = false;
  commit(() => api.putDay(key, send));
  return true;
}

form.addEventListener("submit", (e) => {
  e.preventDefault();
  if (saveLog()) dlg.close();
});

document.getElementById("logdelete").addEventListener("click", () => {
  const key = form.elements.date.value;
  const manual = state.raw[key]?.manual;
  if (state.demo || !manual || !Object.keys(manual).length) return;
  if (!confirm(`Clear everything you logged for ${fmtDay(key)} — including its food diary, lifts and the workouts you added? Apple Health's steps and workouts for that day stay.`)) return;
  setDay(key, {});
  dlg.close();
  commit(() => api.deleteDay(key));
});

/* ── day details ───────────────────────────────────────────────────────── */

const daydlg = document.getElementById("daydlg");
function openDay(key) {
  daydlg.querySelector(".daybody").innerHTML = dayDetails(ctx(), key);
  daydlg.showModal();
}
daydlg.addEventListener("click", (e) => {
  if (e.target === daydlg || e.target.closest("[data-close]")) daydlg.close();
});

/* ── the food diary and your library ───────────────────────────────────── */

/* Foods to save before the day that uses them, so the server can count the use. */
const pendingFoods = new Map();
function upsert(kind, item) {
  const list = state.library[kind];
  const i = list.findIndex((x) => x.id === item.id);
  if (i >= 0) list[i] = item; else list.unshift(item);
}
async function flushFoods() {
  for (const [id, food] of [...pendingFoods]) {
    pendingFoods.delete(id);
    await api.putItem("food", food);
  }
}

const sheetApi = {
  state: () => state,
  ui: () => ui,
  today: () => todayKey(),
  dayLabel: (k) => dayLabel(k, todayKey()),
  search: (q) => api.searchFood(q),
  estimate: async (text) => (await api.estimateFood(text)).food,
  toast,
  saveFoodLater(food) { upsert("foods", food); pendingFoods.set(food.id, food); },
  async saveFood(food) {
    upsert("foods", food);
    render();
    try { await api.putItem("food", food); } catch (err) { failed(err); await reload(); }
  },
  /** Add or replace diary entries on a day. */
  async saveEntries(key, entries, { replace = [] } = {}) {
    leaveDemo();
    const manual = { ...(state.raw[key]?.manual || {}) };
    const foods = [...(manual.foods || [])];
    const at = new Date().toISOString();
    for (const e of entries) {
      const i = replace.includes(e.id) ? foods.findIndex((x) => x.id === e.id) : -1;
      if (i >= 0) { foods[i] = e; continue; }
      foods.push(e);
      // Mirror the server's count, so Recent and Frequent update straight away.
      const f = e.foodId && state.library.foods.find((x) => x.id === e.foodId);
      if (f) f.uses = { count: (f.uses?.count || 0) + 1, lastUsedAt: at };
    }
    manual.foods = foods;
    setDay(key, manual);
    render();
    try {
      await flushFoods();
      await api.patchDay(key, { foods });
    } catch (err) {
      failed(err);
      await refresh().catch(() => {});
      render();
    }
  },
  async removeEntry(key, id) {
    leaveDemo();
    const manual = { ...(state.raw[key]?.manual || {}) };
    manual.foods = (manual.foods || []).filter((e) => e.id !== id);
    if (!manual.foods.length) delete manual.foods;
    setDay(key, manual);
    commit(() => api.patchDay(key, { foods: manual.foods || [] }));
  },
  async saveMeal(meal) {
    upsert("meals", meal);
    render();
    try { await flushFoods(); await api.putItem("meal", meal); } catch (err) { failed(err); await reload(); }
  },
  async deleteMeal(id) {
    state.library.meals = state.library.meals.filter((m) => m.id !== id);
    commit(() => api.deleteItem("meal", id));
  },
};
initFoodSheet(sheetApi);

/* Sample foods and meals change on screen only; they're never written to the server. */
const isSample = (id) => String(id).startsWith("demo_");
function updateFood(id, change) {
  const f = state.library.foods.find((x) => x.id === id);
  if (!f) return;
  const next = cleanFood(change(structuredClone(f)));
  next.uses = f.uses;
  upsert("foods", next);
  if (isSample(id)) { render(); return; }
  commit(() => api.putItem("food", next));
}
function updateMeal(id, change) {
  const m = state.library.meals.find((x) => x.id === id);
  if (!m) return;
  const next = cleanMeal(change(structuredClone(m)));
  upsert("meals", next);
  if (isSample(id)) { render(); return; }
  commit(() => api.putItem("meal", next));
}
function updateReward(id, change) {
  const r = state.library.rewards.find((x) => x.id === id);
  if (!r) return;
  const next = cleanReward(change(structuredClone(r)));
  upsert("rewards", next);
  commit(() => api.putItem("reward", next));
}

/** Complete / in progress: the one switch that lets a day count toward averages and badges. */
function markFoodDone(key, done) {
  leaveDemo();
  const manual = { ...(state.raw[key]?.manual || {}) };
  if (done) manual.foodDone = true; else delete manual.foodDone;
  setDay(key, manual);
  commit(() => api.patchDay(key, { foodDone: done ? true : null }));
}

/* ── the panel: badge details, next unlocks, rewards, lifts ────────────── */

const paneldlg = document.getElementById("paneldlg");
const panelBody = paneldlg.querySelector(".panelbody");
let panel = null; // { kind, id?, ach? }

function panelHtml() {
  const c = ctx();
  switch (panel.kind) {
    case "next": return nextPanel(c);
    case "badge": return badgeDetail(c, panel.id);
    case "reward": return rewardForm(c, panel.id ? state.library.rewards.find((r) => r.id === panel.id) : null, panel.ach);
    case "lifts": return liftForm(c, liftDraft);
    case "workout": return workoutForm(c, workoutDraft, getDayStart());
    case "measure": return measureForm(c, panel.key);
    case "photo": return photoForm(c, photoDraft);
    case "recipe": return recipeForm(c, recipeDraft);
    case "grocery": return groceryForm(c, groceryPicks, groceryHave);
    case "groomitem": return itemForm(c, groomDraft);
    case "product": return productForm(c, productDraft);
    case "groomskip": return skipForm(c, groomDraft);
    case "water": return waterForm(c, hydDraft);
    case "lytes": return lytesForm(c, hydDraft);
    case "readsession": return sessionForm(c, readDraft);
    case "book": return bookForm(c, bookDraft);
    default: return R.panels[panel.kind]?.(c, panel) ?? "";
  }
}
function openPanel(p) {
  panel = p;
  panelBody.innerHTML = panelHtml();
  paintIx(panelBody);
  paneldlg.classList.toggle("wide", ["lifts", "next", "measure", "photo", "recipe", "grocery", "groomitem", "product", "book", "record", "wide"].includes(p.kind) || !!p.wide);
  if (!paneldlg.open) paneldlg.showModal();
  const first = panelBody.querySelector("[data-focus]") || panelBody.querySelector("input:not([type=hidden]), select");
  if (first && matchMedia("(pointer: fine)").matches && p.kind !== "badge") first.focus();
}
/** Redraw the open panel (its data changed), keeping the scroll position. */
function refreshPanel() {
  if (!panel || !paneldlg.open) return;
  if (panel.kind === "reward") return; // a form being typed into is left alone
  if (panel.kind === "lifts") syncLifts();
  redrawPanel();
}
/**
 * Redraw from the draft as it is. The lift form's own buttons read the form
 * first and then add, remove or replace rows — reading it again here would
 * pour the old rows' values into the new ones.
 */
let redrawing = false;
function redrawPanel() {
  // replacing the panel blurs a focused input, which can fire change → another redraw mid-replace
  if (!panel || !paneldlg.open || redrawing) return;
  redrawing = true;
  try {
    const top = paneldlg.scrollTop;
    panelBody.innerHTML = panelHtml();
    paintIx(panelBody);
    paneldlg.scrollTop = top;
  } finally { redrawing = false; }
}
function closePanel() {
  panel = null;
  if (paneldlg.open) paneldlg.close();
}
paneldlg.addEventListener("click", (e) => {
  if (e.target === paneldlg || e.target.closest("[data-close]")) closePanel();
});
paneldlg.addEventListener("close", () => { panel = null; });
paneldlg.addEventListener("submit", (e) => {
  const f = e.target.closest("[data-form]");
  if (!f || !FORMS[f.dataset.form]) return;
  e.preventDefault();
  submitOnce(f);
});

/** A double click or a double Enter saves once: the same form can't submit again within 700 ms. */
const lastSubmit = new WeakMap();
function submitOnce(f) {
  const now = Date.now();
  if (now - (lastSubmit.get(f) || 0) < 700) return;
  lastSubmit.set(f, now);
  FORMS[f.dataset.form](f);
}

/* ── portion calculator & recipes ──────────────────────────────────────── */

const recipeOf = (id) => (state.library.recipes || []).find((r) => r.id === id);
const blankIng = () => ({ name: "", amount: null, unit: "g", state: "raw", kcal: null, protein: null, carbs: null, fat: null, fiber: null });
let recipeDraft = null, groceryPicks = {}, groceryHave = {};
function draftFrom(r, mode) {
  const v = currentVersion(r);
  return { mode, id: r.id, name: r.name, label: v.label, versionId: v.id, defaultPortion: r.defaultPortion, ingredients: structuredClone(v.ingredients), cookedWeight: v.cookedWeight, cookedEstimate: v.cookedEstimate, notes: v.notes || "", per100: v.per100 };
}
function openRecipe(d) { recipeDraft = d; openPanel({ kind: "recipe" }); }
function saveRecipe(r, msg) {
  const clean = cleanRecipe(r);
  if (!clean) return;
  leaveDemo();
  state.library.recipes ||= [];
  upsert("recipes", clean);
  commit(() => api.putItem("recipe", clean)).then(() => msg && toast(msg));
}
/** Read the recipe form back into the draft. */
function syncRecipe() {
  const f = panelBody.querySelector("form[data-form=recipe]");
  if (!f || !recipeDraft) return;
  const el = f.elements;
  recipeDraft.name = el.name.value; recipeDraft.label = el.label.value; recipeDraft.notes = el.notes.value;
  recipeDraft.defaultPortion = Number(el.defaultPortion.value) || 0;
  recipeDraft.cookedWeight = Number(el.cookedWeight.value) || null;
  recipeDraft.cookedEstimate = el.cookedEstimate.checked;
  recipeDraft.ingredients.forEach((g, i) => {
    if (!el[`in-${i}`]) return;
    g.name = el[`in-${i}`].value; g.unit = el[`iu-${i}`].value; g.state = el[`is-${i}`].value; g.estimate = el[`ie-${i}`].checked;
    const a = el[`ia-${i}`].value; g.amount = a === "" ? null : Number(a);
    for (const k of ["kcal", "protein", "carbs", "fat", "fiber"]) { const v = el[`i${k}-${i}`].value; g[k] = v === "" ? null : Number(v); }
  });
}
function recipeTotalsRefresh() {
  const box = panelBody.querySelector("[data-rtot]");
  if (!box || !recipeDraft) return;
  const t = versionTotals({ ingredients: recipeDraft.ingredients });
  const cw = recipeDraft.cookedWeight;
  const p = cw > 0 ? Object.fromEntries(["kcal", "protein", "carbs", "fat", "fiber"].map((k) => [k, (t[k] / cw) * 100])) : null;
  box.innerHTML = totalsHtml(t, p, cw);
}
paneldlg.addEventListener("input", (e) => {
  if (panel?.kind !== "recipe") return;
  const name = e.target.name || "";
  syncRecipe();
  const m = name.match(/^i[au]-(\d+)$/);
  const mk = name.match(/^i(kcal|protein|carbs|fat|fiber)-(\d+)$/);
  if (m) {
    // a looked-up ingredient rescales when its amount or unit changes
    const g = recipeDraft.ingredients[Number(m[1])];
    const v = g?.basis && g.amount > 0 ? scaleIngredient(g) : null;
    if (v) {
      Object.assign(g, v);
      for (const k of ["kcal", "protein", "carbs", "fat", "fiber"]) e.target.form.elements[`i${k}-${m[1]}`].value = v[k] ?? "";
    }
  } else if (mk) {
    // typing a number yourself makes the numbers yours: it stops rescaling from the looked-up food
    const g = recipeDraft.ingredients[Number(mk[2])];
    if (g?.basis) { delete g.basis; e.target.closest(".ing")?.querySelector(".ing-basis")?.remove(); }
  }
  recipeTotalsRefresh();
});
paneldlg.addEventListener("change", (e) => {
  if (panel?.kind === "recipe" && /^iu-\d+$/.test(e.target.name || "")) {
    syncRecipe();
    const i = Number(e.target.name.slice(3)), g = recipeDraft.ingredients[i];
    const v = g?.basis && g.amount > 0 ? scaleIngredient(g) : null;
    if (g?.basis && !v) toast(`Can't convert ${g.unit} for ${g.basis.name || "this food"} — try g or oz`);
    if (v) { Object.assign(g, v); for (const k of ["kcal", "protein", "carbs", "fat", "fiber"]) e.target.form.elements[`i${k}-${i}`].value = v[k] ?? ""; }
    recipeTotalsRefresh();
  }
  if (panel?.kind !== "grocery") return;
  if (e.target.dataset.gpick) { groceryPicks[e.target.dataset.gpick] = Number(e.target.value) || 0; setTimeout(redrawPanel); }
  if (e.target.dataset.ghave) { const v = e.target.value; if (v === "") delete groceryHave[e.target.dataset.ghave]; else groceryHave[e.target.dataset.ghave] = Number(v); setTimeout(redrawPanel); }
});

let calcSave;
view.addEventListener("input", (e) => {
  const kind = e.target.dataset?.calc;
  if (kind !== "slide" && kind !== "grams") return;
  const c = ctx(), calc = calcState(ui, c), i = Number(e.target.dataset.i);
  if (!calc.rows[i]) return;
  const g = Math.max(0, Math.min(5000, Math.round(Number(e.target.value) || 0)));
  calc.rows[i].grams = g;
  const row = view.querySelector(`[data-crow="${i}"]`);
  if (kind === "slide") { const n = row?.querySelector('[data-calc="grams"]'); if (n) n.value = g; }
  else { const s = row?.querySelector('[data-calc="slide"]'); if (s) s.value = Math.min(1000, g); }
  patchCalc(view, ctx(), foodDay(c));
  clearTimeout(calcSave);
  calcSave = setTimeout(() => saveCalc(ui), 400);
});
view.addEventListener("change", (e) => {
  const d = e.target.dataset || {};
  if (d.calc === "add" && e.target.value) {
    const r = recipeOf(e.target.value), calc = calcState(ui, ctx());
    if (r && !calc.rows.some((x) => x.id === r.id)) calc.rows.push({ id: r.id, grams: r.defaultPortion });
    saveCalc(ui); render();
  } else if (d.calc === "meal") { calcState(ui, ctx()).meal = e.target.value; saveCalc(ui); }
  else if (d.calc === "grams" || d.calc === "slide") saveCalc(ui); // no redraw here: change fires on every arrow key and on blur
  else if (d.recCur) { const r = recipeOf(d.recCur); if (r) saveRecipe({ ...r, current: e.target.value }, "Switched batch — new portions use it; logged ones keep their numbers"); }
});

/* ── forecast what-if ───────────────────────────────────────────────────── */

// The sliders redraw only the chart and summary under them, so dragging keeps focus.
let fcTimer;
view.addEventListener("input", (e) => {
  if (!e.target.matches("[data-fc]")) return;
  const el = e.target;
  ui.fc = { ...(ui.fc || {}), [el.name]: el.type === "checkbox" ? el.checked : Number(el.value) };
  const label = view.querySelector(`[data-fc-v="${el.name}"]`);
  const c = ctx();
  if (label) label.textContent = fcValueText(c, el.name, Number(el.value));
  clearTimeout(fcTimer);
  fcTimer = setTimeout(() => {
    const cc = ctx();
    const out = view.querySelector("[data-fc-out]");
    if (!out) return;
    out.innerHTML = projectionOut(cc);
    out.querySelectorAll("[data-chart]").forEach((ch) => { const w = Math.floor(ch.clientWidth); if (w) { ch.innerHTML = CHARTS[ch.dataset.chart](cc, w); ch.dataset.w = w; } });
    const reset = view.querySelector("[data-fc-reset]");
    if (reset) reset.hidden = false;
  }, 60);
});

/* ── body composition ──────────────────────────────────────────────────── */

let photoDraft = null; // { date, pose, album } for the add-photo form
let groomDraft = null; // { id?, section?, key? } for the step editor and the skip dialog
let productDraft = null; // { id?, category? } for the product form
let hydDraft = null; // { key, id? } for changing a drink or logging electrolytes
let readDraft = null; // { key, id?, prefill?, fromTimer? } for a reading session
let bookDraft = null; // { id? } for a library title

/* ── reading ───────────────────────────────────────────────────────────── */

function saveTimer(t) {
  ui.readTimer = t;
  try { if (t) localStorage.setItem("ash-reading-timer", JSON.stringify(t)); else localStorage.removeItem("ash-reading-timer"); } catch { /* this browser only */ }
}
setInterval(() => {
  if (!ui.readTimer?.running) return;
  const txt = timerText(timerMs(ui.readTimer));
  document.querySelectorAll("[data-reading-clock]").forEach((el) => { el.textContent = txt; });
}, 1000);
/** The format you read last, for new sessions. */
function lastReadFormat() {
  for (let i = 0; i < 30; i++) { const s = Object.values(state.days[gAdd(todayKey(), -i)]?.reading || {}).at(-1); if (s) return s.format; }
  return "book";
}
/** Save a session (null removes it); a planned title you log time on becomes "currently reading". */
function saveSession(key, id, value) {
  leaveDemo();
  const manual = { ...(state.raw[key]?.manual || {}) };
  const map = { ...(manual.reading || {}) };
  if (value == null) delete map[id]; else map[id] = value;
  if (Object.keys(map).length) manual.reading = map; else delete manual.reading;
  setDay(key, manual);
  commit(() => api.patchDay(key, { reading: { [id]: value } }));
  const b = value?.book && (state.library.books || []).find((x) => x.id === value.book);
  if (b && (b.status === "planned" || !b.started)) saveBook({ ...b, status: b.status === "planned" ? "reading" : b.status, started: b.started || key });
}
function saveBook(b) {
  const clean = cleanBook(b);
  if (!clean) return null;
  const list = state.library.books || [];
  state.library.books = list.some((x) => x.id === clean.id) ? list.map((x) => (x.id === clean.id ? clean : x)) : [...list, clean];
  commit(() => api.putItem("book", clean));
  return clean;
}

/* ── hydration ─────────────────────────────────────────────────────────── */

/** Change one drink or electrolyte entry on a day (null removes it), here and on the server. */
function saveDrink(key, field, id, value) {
  leaveDemo();
  const manual = { ...(state.raw[key]?.manual || {}) };
  const map = { ...(manual[field] || {}) };
  if (value == null) delete map[id]; else map[id] = value;
  if (Object.keys(map).length) manual[field] = map; else delete manual[field];
  setDay(key, manual);
  commit(() => api.patchDay(key, { [field]: { [id]: value } }));
}
/** Save new step targets (from today), keeping the rest of the plan. */
function saveStepPlan(plan) {
  const clean = cleanStepPlan(plan);
  if (!clean) return;
  state.goals = { ...state.goals, stepPlan: clean };
  const { plan: _p, ...send } = state.goals;
  commit(() => api.putGoals(send)).then(() => flash("#steps-settings", "Saved"));
}
/** The plan with one of today's targets changed: every day, a day type, or this weekday. */
function setStepTarget(bucket, value, key) {
  const today = todayKey();
  const plan = stepPlanOf(state.goals);
  const e = { ...entryAt(plan, today), days: { ...(entryAt(plan, today).days || {}) } };
  if (bucket === "weekday") { const [y, m, d] = key.split("-").map(Number); e.days[STEP_WD[new Date(y, m - 1, d, 12).getDay()]] = value; }
  else e[bucket] = value;
  const { from, ...entry } = e;
  saveStepPlan(withTargets(state.goals, entry, today));
}
const drinkId = () => `w${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
/**
 * What a water entry stores about the drink: nothing for plain water, else the drink's id and
 * its name then (so the entry still reads right if the drink later leaves your settings).
 * `prev` is the entry being changed: it keeps its drink when that drink is no longer in settings.
 */
function drinkTag(id, prev) {
  if (!id) return {};
  const t = hydrationOf(state.goals).drinks.find((x) => x.id === id);
  if (t) return { drink: t.id, name: t.name };
  return prev?.drink === id ? { drink: id, ...(prev.name ? { name: prev.name } : {}) } : {};
}

/* ── grooming ──────────────────────────────────────────────────────────── */

function saveProduct(p) {
  const list = state.library.products || [];
  const clean = cleanProduct(p);
  if (!clean) return;
  delete clean.example; // saved from the page: yours now
  state.library.products = list.some((x) => x.id === clean.id) ? list.map((x) => (x.id === clean.id ? clean : x)) : [...list, clean];
  commit(() => api.putItem("product", clean));
}

/** Change one step on one day (true · { skip } · { times } · null to clear), here and on the server. */
function saveGroom(key, id, value) {
  leaveDemo();
  const manual = { ...(state.raw[key]?.manual || {}) };
  const groom = { ...(manual.groom || {}) };
  if (value == null) delete groom[id]; else groom[id] = value;
  if (Object.keys(groom).length) manual.groom = groom; else delete manual.groom;
  setDay(key, manual);
  commit(() => api.patchDay(key, { groom: { [id]: value } }));
}
const groomEntry = (key, id) => state.raw[key]?.manual?.groom?.[id];
/** Save the routine (the first save also records the day it started). */
function saveRoutine(next) {
  const routine = cleanRoutine({ ...next, start: next.start || Object.keys(state.days).filter((k) => state.days[k]?.groom).sort()[0] || todayKey() });
  state.grooming = routine;
  commit(() => api.putGrooming(routine));
}
const editItem = (id, fn) => saveRoutine({ ...routineOf(ctx()), items: routineOf(ctx()).items.map((x) => (x.id === id ? fn(x) : x)) });
const nowHM = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
function openMeasure(key) {
  const today = todayKey();
  if (!key || key > today) key = today;
  if (daydlg.open) daydlg.close();
  openPanel({ kind: "measure", key });
}
/** Measurements typed in the form, in inches (what's stored). */
function readMeas(f) {
  const k = f.dataset.unit === "cm" ? 1 / 2.54 : 1;
  const out = {};
  for (const m of MEASURES) {
    const el = f.elements[`m-${m}`];
    const v = Number(el?.value);
    if (el && el.value.trim() !== "" && v > 0) out[m] = Math.round(v * k * 10) / 10;
  }
  return out;
}
/** Change some of a day's body fields here and on the server (null clears one). */
function saveBody(key, fields) {
  leaveDemo();
  const manual = { ...(state.raw[key]?.manual || {}) };
  for (const [k, v] of Object.entries(fields)) { if (v == null) delete manual[k]; else manual[k] = v; }
  setDay(key, manual);
  commit(() => api.patchDay(key, fields));
}
function saveUnit(unit) {
  state.goals = { ...state.goals, lengthUnit: unit };
  const { plan, ...send } = state.goals;
  commit(() => api.putGoals(send));
}
/** Shrink to `max` px on the long side and re-encode as JPEG — which also drops the photo's metadata. */
async function shrinkPhoto(file, max) {
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: "from-image" }); } catch { throw new Error("this browser can't open that image type — try a JPEG or PNG"); }
  const s = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * s), h = Math.round(bmp.height * s);
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  c.getContext("2d").drawImage(bmp, 0, 0, w, h);
  bmp.close?.();
  const blob = await new Promise((res) => c.toBlob(res, "image/jpeg", 0.85));
  if (!blob) throw new Error("couldn't prepare the photo");
  const data = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(",")[1]); r.onerror = () => rej(new Error("couldn't read the photo")); r.readAsDataURL(blob); });
  return { data, width: w, height: h };
}
function navyHint(f) {
  const g = state.goals;
  const v = g.sex && g.heightIn > 0 ? navyBodyFat(g.sex, g.heightIn, readMeas(f)) : null;
  const el = f.querySelector("[data-navy]");
  if (el) el.innerHTML = navyText(g, v);
}
paneldlg.addEventListener("input", (e) => {
  if (panel?.kind === "measure" && e.target.name?.startsWith("m-")) navyHint(e.target.form);
  if (panel?.kind === "photo" && e.target.matches("[data-ghost-op]")) {
    const gh = panelBody.querySelector("[data-ghost]");
    if (gh) gh.style.opacity = String(Number(e.target.value) / 100);
  }
});
paneldlg.addEventListener("change", (e) => {
  if (panel?.kind === "measure" && e.target.matches("[data-meas-day]") && e.target.value) {
    const today = todayKey();
    panel.key = e.target.value > today ? today : e.target.value;
    redrawPanel();
  }
  if (panel?.kind === "measure" && e.target.matches("[data-meas-unit]")) {
    // keep what's typed: carry it over in inches, switch the unit, redraw, refill
    const f = e.target.form, typed = readMeas(f), bf = f.elements.bodyFat.value, method = f.elements.bodyFatMethod.value;
    const unit = e.target.value;
    saveUnit(unit);
    redrawPanel();
    const nf = panelBody.querySelector("form[data-form=measure]");
    for (const [m, v] of Object.entries(typed)) nf.elements[`m-${m}`].value = (unit === "cm" ? v * 2.54 : v).toFixed(1);
    nf.elements.bodyFat.value = bf; nf.elements.bodyFatMethod.value = method;
    navyHint(nf);
  }
  if (panel?.kind === "groomitem" && e.target.matches("[data-groom-type]")) e.target.form.dataset.type = e.target.value;
  if (panel?.kind === "groomitem" && e.target.matches("[data-groom-start]")) e.target.form.dataset.start = e.target.value;
  if (panel?.kind === "photo" && e.target.matches("[data-photo-file]")) {
    const file = e.target.files[0];
    const box = panelBody.querySelector("[data-photo-prev]");
    if (!file || !box) return;
    const img = box.querySelector("[data-prev]");
    if (img.src.startsWith("blob:")) URL.revokeObjectURL(img.src);
    img.src = URL.createObjectURL(file);
    box.hidden = false;
  }
  if (panel?.kind === "photo" && e.target.matches("[data-photo-pose]")) {
    photoDraft.pose = e.target.value;
    const ghost = lastPhotoOf(state.photos, photoDraft.pose);
    const gh = panelBody.querySelector("[data-ghost]"), op = panelBody.querySelector("[data-ghost-op]"), l = panelBody.querySelector("[data-ghost-l]");
    if (gh) { gh.hidden = !ghost; if (ghost) gh.src = photoSrc(ghost); }
    if (op) op.hidden = !ghost;
    if (l) l.textContent = ghostLabel(ghost, photoDraft.pose);
  }
});
view.addEventListener("change", (e) => {
  if (e.target.matches?.("[data-look-day]")) { ui.lookDay = e.target.value || null; render(); return; }
  const p = e.target.dataset?.photo;
  if (!p || p === "x") return;
  const album = e.target.dataset.album || "body";
  if (p === "A" || p === "B") setPhotoUi(ui, album, p, e.target.value);
  else if (p === "grid") setPhotoUi(ui, album, "grid", e.target.checked);
  render();
});
view.addEventListener("input", (e) => {
  if (e.target.dataset?.photo !== "x") return;
  const x = Number(e.target.value);
  setPhotoUi(ui, e.target.dataset.album || "body", "x", x);
  e.target.closest(".pslider")?.style.setProperty("--x", `${x}%`);
});

/* ── lifting ───────────────────────────────────────────────────────────── */

/* ── workouts you add yourself ─────────────────────────────────────────── */

let workoutDraft = null; // { key: the day it was on when opened, id when editing, type, time, durationMin, kcal, distance, distanceUnit }
const pad2 = (n) => String(n).padStart(2, "0");

function openWorkout(key, id) {
  const today = todayKey();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key || "") || key > today) key = today;
  const saved = id ? (state.raw[key]?.manual?.workouts || []).find((w) => w.id === id) : null;
  // Logging today's straight after it: an hour ago, to the nearest 5 minutes, to start from.
  const ago = new Date(Date.now() - 3600_000);
  workoutDraft = saved
    ? { key, id: saved.id, type: saved.type, time: saved.start.slice(11, 16), durationMin: saved.durationMin, kcal: saved.kcal, distance: saved.distance, distanceUnit: saved.distanceUnit }
    : { key, id: null, type: "", time: key === today ? `${pad2(ago.getHours())}:${pad2(Math.floor(ago.getMinutes() / 5) * 5)}` : "", durationMin: "", kcal: "", distance: "", distanceUnit: "mi" };
  if (daydlg.open) daydlg.close();
  openPanel({ kind: "workout" });
}

/** One day's workouts of yours, saved (an empty list clears them). */
function saveWorkouts(key, list) {
  leaveDemo(); // first, so sample days never get mixed into yours
  const manual = { ...(state.raw[key]?.manual || {}) };
  const ws = [...list].sort((a, b) => (a.start < b.start ? -1 : 1));
  if (ws.length) manual.workouts = ws; else delete manual.workouts;
  setDay(key, manual);
  return commit(() => api.patchDay(key, { workouts: ws.length ? ws : null }));
}

let liftDraft = null; // { key: the day it saves on, from: the day its lifts came from, lifts, lateNight }
const lastUnit = () => liftDraft?.lifts.flatMap((l) => l.sets).map((x) => x.unit).filter(Boolean).pop() || "lb";
function openLifts(key) {
  const today = todayKey();
  if (key > today) key = today;
  const saved = state.raw[key]?.manual?.lifts || [];
  liftDraft = {
    key, from: key,
    lifts: saved.length ? structuredClone(saved) : [{ exercise: "", sets: [{ reps: "", weight: "", unit: lastUnit() }] }],
    lateNight: getDayStart() === 0 && new Date().getHours() < 5, // with a later day start, it's already yesterday until then
  };
  if (daydlg.open) daydlg.close();
  openPanel({ kind: "lifts" });
}
/**
 * Point the form at another day. An empty form just shows that day; one
 * with lifts in it carries them there (see strength.js).
 */
function liftDay(next) {
  const today = todayKey();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(next || "")) return redrawPanel();
  if (next > today) next = today;
  if (next === liftDraft.key) return redrawPanel();
  if (!liftTyped(liftDraft)) return openLifts(next);
  liftDraft.key = next;
  redrawPanel();
}
/** Read what's typed into the draft before the form redraws. */
function syncLifts() {
  const f = panelBody.querySelector("[data-form=lifts]");
  if (!f || !liftDraft) return;
  liftDraft.lifts.forEach((l, i) => {
    l.exercise = f.elements[`ex-${i}`]?.value ?? l.exercise;
    l.sets.forEach((st, j) => {
      st.reps = f.elements[`r-${i}-${j}`]?.value ?? st.reps;
      st.weight = f.elements[`w-${i}-${j}`]?.value ?? st.weight;
      st.unit = f.elements[`u-${i}-${j}`]?.value ?? st.unit;
    });
  });
}
// The day field: a date picked from the calendar applies at once; one being
// typed applies on Enter or when you leave the field, so the form doesn't
// redraw under your keystrokes.
let dayTypedAt = 0;
// Naming an exercise you've done before shows what you did last time, without redrawing the form.
paneldlg.addEventListener("input", (e) => {
  const m = /^ex-(\d+)$/.exec(e.target.name || "");
  if (!m || !liftDraft) return;
  syncLifts();
  const box = panelBody.querySelector(`[data-last="${m[1]}"]`);
  if (box) box.innerHTML = lastTimeHtml(state.days, liftDraft, Number(m[1]));
});
paneldlg.addEventListener("keydown", (e) => {
  if (e.target.name !== "day" || !liftDraft || panel?.kind !== "lifts") return;
  dayTypedAt = Date.now();
  if (e.key === "Enter") { e.preventDefault(); syncLifts(); liftDay(e.target.value); }
});
paneldlg.addEventListener("change", (e) => {
  if (e.target.name !== "day" || !liftDraft || panel?.kind !== "lifts" || Date.now() - dayTypedAt < 400) return;
  syncLifts();
  liftDay(e.target.value);
});
paneldlg.addEventListener("focusout", (e) => {
  if (e.target.name !== "day" || !liftDraft || panel?.kind !== "lifts" || !e.target.isConnected || e.target.value === liftDraft.key) return;
  syncLifts();
  liftDay(e.target.value);
});
/* ── the muscle map: a muscle and its row light up together ────────────── */
const muscleHl = (e, on) => {
  const el = e.target.closest?.(".musclemap [data-m]");
  if (!el) return;
  for (const x of document.querySelectorAll(`.musclemap [data-m="${el.dataset.m}"]`)) x.classList.toggle("hl", on);
};
document.addEventListener("mouseover", (e) => muscleHl(e, true));
document.addEventListener("mouseout", (e) => muscleHl(e, false));

/* ── a photo of your workout log, read into the form ───────────────────── */

const setsKey = (l) => `${String(l.exercise).trim().toLowerCase()}|${l.sets.map((s) => `${Number(s.reps)}x${Number(s.weight)}${s.unit}`).join(",")}`;

/** Put what was read into the form: after anything typed, an exact repeat (the same photo twice) left out. */
function addReadLifts(read) {
  const typed = liftDraft.lifts.filter((l) => l.exercise.trim() || l.sets.some((s) => String(s.reps ?? "").trim()));
  const have = new Set(typed.map(setsKey));
  const fresh = read.filter((l) => !have.has(setsKey(l)));
  liftDraft.lifts = [...typed, ...fresh.map((l) => ({ exercise: l.exercise, sets: l.sets.map((s) => ({ reps: s.reps, weight: s.weight, unit: s.unit })) }))];
  if (!liftDraft.lifts.length) liftDraft.lifts = [{ exercise: "", sets: [{ reps: "", weight: "", unit: lastUnit() }] }];
  return { exercises: fresh.length, sets: fresh.reduce((n, l) => n + l.sets.length, 0), skipped: read.length - fresh.length };
}

async function readLiftPhotos(files) {
  const imgs = [...(files || [])].filter((f) => f.type.startsWith("image/")).slice(0, 4);
  if (!imgs.length || !liftDraft || liftDraft.reading) return;
  syncLifts();
  const draft = liftDraft;
  draft.reading = imgs.length;
  draft.photoNote = null;
  redrawPanel();
  try {
    const photos = [];
    for (const f of imgs) photos.push((await shrinkPhoto(f, 2000)).data);
    const r = await api.readLiftPhotos({ photos, today: todayKey(), known: knownExercises(state.days).slice(0, 80), unit: lastUnit() });
    if (liftDraft !== draft) return; // closed or reopened meanwhile
    syncLifts();
    draft.photoNote = { ...addReadLifts(r.lifts || []), unclear: r.unclear || [], date: r.date || null, photos: imgs.length };
  } catch (e) {
    if (liftDraft === draft) draft.photoNote = { error: e.message || "something went wrong" };
  } finally {
    draft.reading = 0;
    if (liftDraft === draft && panel?.kind === "lifts") redrawPanel();
  }
}
paneldlg.addEventListener("change", (e) => {
  if (!e.target.matches?.("[data-liftphoto]")) return;
  readLiftPhotos(e.target.files);
  e.target.value = "";
});
// A screenshot pasted or dropped onto Log lifts is read the same way.
paneldlg.addEventListener("paste", (e) => {
  if (panel?.kind !== "lifts") return;
  const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith("image/"));
  if (!files.length) return;
  e.preventDefault();
  readLiftPhotos(files);
});
paneldlg.addEventListener("dragover", (e) => { if (panel?.kind === "lifts" && [...(e.dataTransfer?.items || [])].some((i) => i.type.startsWith("image/"))) e.preventDefault(); });
paneldlg.addEventListener("drop", (e) => {
  if (panel?.kind !== "lifts") return;
  const files = [...(e.dataTransfer?.files || [])].filter((f) => f.type.startsWith("image/"));
  if (!files.length) return;
  e.preventDefault();
  readLiftPhotos(files);
});
function focusLast(sel) {
  const list = panelBody.querySelectorAll(sel);
  list[list.length - 1]?.focus();
}
function saveLifts(lifts) {
  leaveDemo(); // first, so sample days never get mixed into yours
  const writes = liftWrites(state.raw, liftDraft, lifts);
  const { key } = liftDraft;
  const records = newRecords(state.days, key, lifts); // checked against earlier days only
  for (const w of writes) {
    const manual = { ...(state.raw[w.key]?.manual || {}) };
    if (w.lifts.length) manual.lifts = w.lifts; else delete manual.lifts;
    setDay(w.key, manual);
  }
  closePanel();
  if (writes.length > 1) toast(`Moved to ${fmtDay(key)}`);
  else if (key !== todayKey() && lifts.length) toast(`Saved on ${fmtDay(key)}`);
  if (records.length) {
    const r = records[0];
    toast(`New personal record: ${r.exercise}, ${r.weighted ? `${r.weight} ${r.unit} × ${r.reps}` : `${r.reps} reps`}${records.length > 1 ? ` (and ${records.length - 1} more)` : ""}`);
    celebrate(toastEl);
  }
  commit(async () => {
    for (const w of writes) await api.patchDay(w.key, { lifts: w.lifts });
  });
}

/** The list with any names or doses typed into Settings but not saved yet, so a Pause or Resume never loses them. */
function suppEdits() {
  const f = document.getElementById("sec-supplements");
  return (state.goals.supplements || DEFAULT_SUPPLEMENTS).map((s) => {
    const name = f?.elements[`sn-${s.id}`]?.value.trim();
    const dose = f?.elements[`sd-${s.id}`]?.value.trim();
    return { ...s, ...(name ? { name } : {}), ...(dose !== undefined ? { dose } : {}) };
  });
}

function saveSupplements(list) {
  state.goals = { ...state.goals, supplements: cleanSupplements(list) };
  const { plan, ...send } = state.goals;
  commit(() => api.putGoals(send)).then(() => flash("#sec-supplements", "Saved"));
}

/* ── settings forms ────────────────────────────────────────────────────── */

const FORMS = {
  workout(f) {
    const today = todayKey();
    const key = f.elements.day.value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || key > today) { toast("Pick a day up to today"); return; }
    const w = cleanManualWorkout({
      id: workoutDraft.id || newWorkoutId(), type: f.elements.type.value, start: manualStamp(key, f.elements.time.value, getDayStart()),
      durationMin: f.elements.durationMin.value, kcal: f.elements.kcal.value, distance: f.elements.distance.value, distanceUnit: f.elements.distanceUnit.value,
    });
    if (!w) { toast("Give it a type, a start time and how many minutes it took (up to 600)"); return; }
    const from = workoutDraft.key;
    const editing = Boolean(workoutDraft.id);
    // Moved to another day: off the old one, onto the new one.
    if (editing && from !== key) saveWorkouts(from, (state.raw[from]?.manual?.workouts || []).filter((x) => x.id !== w.id));
    saveWorkouts(key, [...(state.raw[key]?.manual?.workouts || []).filter((x) => x.id !== w.id), w]);
    closePanel();
    const hidden = state.days[key]?.workoutsHidden?.includes(w.id);
    toast(`${editing ? (from !== key ? "Moved" : "Saved") : "Added"}: ${workoutLine(w)}${key !== today ? ` · ${fmtDay(key)}` : ""}${hidden ? " — Apple Health has this one too, so its version shows" : ""}`);
  },
  lifts(f) {
    syncLifts();
    // A day typed into the field but not yet applied: show it first, save on the next press.
    const typedDay = f.elements.day?.value;
    if (typedDay && typedDay !== liftDraft.key) return liftDay(typedDay);
    const lifts = liftDraft.lifts.map((l) => cleanLift({ ...l, exercise: l.exercise.trim() })).filter(Boolean);
    const typed = liftDraft.lifts.filter((l) => l.exercise.trim() || l.sets.some((x) => x.reps)).length;
    if (typed > lifts.length && !confirm("Some exercises are missing a name or reps and won't be saved. Save the rest?")) return;
    saveLifts(lifts);
  },
  reward(f) {
    const id = f.dataset.id || newId("rew_");
    const prev = state.library.rewards.find((r) => r.id === id);
    const r = cleanReward({
      ...(prev || {}), id,
      name: f.elements.name.value, achievementId: f.elements.achievementId.value || null,
      requirement: f.elements.requirement.value, description: f.elements.description.value,
    });
    if (!r) return;
    if (!f.elements.requirement.value.trim()) delete r.requirement;
    if (!f.elements.description.value.trim()) delete r.description;
    upsert("rewards", r);
    closePanel();
    commit(() => api.putItem("reward", r));
  },
  async plan(f) {
    const days = Object.fromEntries(WEEKDAYS.map((d) => [d, f.elements[d].value]));
    const plan = cleanPlan({ days, since: f.elements.since.value || null });
    const r = await api.putPlan(plan).catch(failed);
    if (!r) return;
    state.savedPlan = r.plan;
    state.plan = r.plan;
    state.goals = { ...state.goals, plan: r.plan };
    render();
    flash("#sec-training", "Plan saved");
  },
  async foodapis(f) {
    const body = { anthropicModel: f.elements.anthropicModel.value, offEnabled: f.elements.offEnabled.checked };
    for (const k of ["usdaKey", "anthropicKey", "fatsecretId", "fatsecretSecret"]) {
      const v = f.elements[k].value.trim();
      if (v) body[k] = v;
    }
    const r = await api.putFoodApis(body).catch(failed);
    if (!r) return;
    await reload();
    flash("#sec-food", "Saved");
  },
  async tiers(f) {
    const body = {};
    for (const c of DEFAULT_CATALOG) {
      const n = c.tiers.map((_, i) => Number(f.elements[`${c.id}-${i}`].value));
      if (n.some((v, i) => !(v > 0) || (i && v <= n[i - 1]))) {
        const el = f.querySelector("[data-err]");
        el.textContent = `${c.name}: each tier must be larger than the one before.`;
        el.hidden = false;
        return;
      }
      body[c.id] = n;
    }
    f.querySelector("[data-err]").hidden = true;
    const r = await api.putTiers(body).catch(failed);
    if (!r) return;
    state.achievements.tiers = r.tiers;
    render();
    flash("#sec-achievements", "Saved — progress recalculated");
  },
  notify(f) {
    const next = readNotifyForm(f, state.notifySettings.settings);
    state.notifySettings.settings = next;
    commit(() => api.putNotifSettings(next)).then(() => flash("#sec-notifications", "Saved"));
  },
  supplements(f) {
    let list = suppEdits();
    const name = f.elements["sn-new"].value.trim();
    const today = todayKey();
    if (name) {
      const same = (s) => s.name.toLowerCase() === name.toLowerCase();
      const paused = pausedSupps(list).find(same);
      if (paused && confirm(`${paused.name} is on your list, paused. Resume it? (Cancel adds a separate one.)`)) {
        list = list.map((x) => (x === paused ? resumeSupp(x, today) : x));
      } else {
        if (!paused && currentSupps(list).some(same) && !confirm(`${name} is already on your list. Add it again?`)) return;
        list.push({ id: suppId(name, list), name, dose: f.elements["sd-new"].value.trim(), periods: [{ from: today }] });
      }
    }
    saveSupplements(list);
  },
  measure(f) {
    const key = f.dataset.key, unit = f.elements.unit.value;
    const meas = readMeas(f);
    const bfv = f.elements.bodyFat.value.trim();
    const bodyFat = bfv === "" ? null : Number(bfv);
    if (bodyFat != null && !(bodyFat >= 2 && bodyFat <= 75)) { alert("Body fat should be between 2 and 75%."); return; }
    if (unit !== (state.goals.lengthUnit === "cm" ? "cm" : "in")) saveUnit(unit);
    closePanel();
    saveBody(key, { meas: Object.keys(meas).length ? meas : null, bodyFat, bodyFatMethod: bodyFat == null ? null : f.elements.bodyFatMethod.value });
    toast(`Saved for ${fmtDay(key)}`);
  },
  readlog(f) {
    const min = Math.round(Number(f.elements.min.value));
    if (!(min >= 1)) return;
    const key = f.dataset.key;
    const e = { min, format: f.elements.format.value, t: key === todayKey() ? nowHM() : undefined };
    if (f.elements.book.value) e.book = f.elements.book.value;
    saveSession(key, drinkId().replace(/^w/, "r"), e);
    f.reset();
    toast(`Logged ${min} minutes`);
  },
  readsession(f) {
    const el = f.elements;
    const min = Math.round(Number(el.min.value));
    if (!(min >= 1)) return;
    const e = { min, format: el.format.value };
    if (el.book.value) e.book = el.book.value;
    if (el.t.value) e.t = el.t.value;
    if (el.note.value.trim()) e.note = el.note.value.trim().slice(0, 300);
    saveSession(f.dataset.key, f.dataset.id || drinkId().replace(/^w/, "r"), e);
    if (readDraft?.fromTimer) saveTimer(null);
    closePanel();
    toast("Session saved");
  },
  async book(f) {
    const el = f.elements;
    const old = f.dataset.id ? (state.library.books || []).find((x) => x.id === f.dataset.id) : null;
    const btn = f.querySelector("[data-book-save]"), err = f.querySelector("[data-book-err]");
    let cover = old?.cover;
    try {
      const file = el.cover.files[0];
      if (file) {
        btn.disabled = true; btn.textContent = "Saving…";
        const { data, width, height } = await shrinkPhoto(file, 600);
        const r = await api.addPhoto({ date: todayKey(), pose: "cover", data, width, height });
        if (old?.cover) api.deletePhoto(old.cover).catch(() => {});
        cover = r.photo.id;
      } else if (el.nocover?.checked && old?.cover) { api.deletePhoto(old.cover).catch(() => {}); cover = undefined; }
    } catch (e) {
      err.textContent = `Couldn't save the cover: ${e.message}`; err.hidden = false; btn.disabled = false; btn.textContent = "Save";
      return;
    }
    leaveDemo();
    const b = saveBook({
      ...(old || {}), id: old?.id, title: el.title.value, author: el.author.value, format: el.format.value, status: el.status.value,
      position: el.position.value, started: el.started.value, finished: el.finished.value || (el.status.value === "completed" && !old?.finished ? todayKey() : ""),
      rating: el.rating.value, notes: el.notes.value, quotes: el.quotes.value.split("\n"), cover,
    });
    if (b) { closePanel(); toast("Saved to your library"); }
  },
  readset(f) {
    const pick = f.querySelector("input[name=target]:checked")?.value;
    const target = pick === "custom" ? Math.round(Number(f.elements.custom.value)) : Number(pick);
    const next = cleanReading({ target: target > 0 ? target : readingOf(state.goals).target, reminder: { on: f.elements.remind.checked, time: f.elements.time.value } });
    state.goals = { ...state.goals, reading: next };
    const { plan, ...send } = state.goals;
    commit(() => api.putGoals(send)).then(() => flash("#read-settings", "Saved"));
  },
  stepscustom(f) {
    const v = Math.round(Number(f.elements.target.value));
    if (!(v >= 500 && v <= 100000)) return;
    setStepTarget(f.dataset.b, v, f.dataset.key);
    toast(`Target set to ${v.toLocaleString("en-US")} from today`);
  },
  stepsset(f) {
    const raw = f.elements.steps.value.trim();
    if (raw === "") return;
    const v = Math.round(Number(raw));
    if (!(v >= 0)) return;
    saveBody(f.dataset.key, { steps: v });
    toast("Steps saved — your count wins for that day");
  },
  stepplan(f) {
    const r = readStepPlanForm(f);
    if (!(r.entry.base >= 500)) return;
    const today = todayKey();
    const plan = stepPlanOf(state.goals);
    const cur = entryAt(plan, today);
    const same = ["base", "training", "rest", "recovery"].every((k) => (cur[k] ?? null) === (r.entry[k] ?? null)) && JSON.stringify(cur.days || {}) === JSON.stringify(r.entry.days || {});
    const { implicit, ...base } = plan;
    const next = same && !implicit ? base : withTargets(state.goals, r.entry, today);
    saveStepPlan({ ...next, checkpoints: r.checkpoints.length ? r.checkpoints : plan.checkpoints, pace: r.pace || plan.pace, reminders: r.reminders });
  },
  watercustom(f) {
    const key = f.dataset.key;
    const a = readAmount(f, "amount");
    if (!a) return;
    ui.hydUnit = a.unit; // the next box starts in the unit you just used
    const t = f.elements.t?.value || (key === todayKey() ? nowHM() : "12:00");
    const tag = drinkTag(f.elements.drink?.value);
    saveDrink(key, "water", drinkId(), { t, ml: a.ml, ...tag });
    f.reset();
    const shown = hydrationOf(state.goals).unit === "oz" ? "oz" : "ml";
    const what = tag.name ? `${tag.name} · ` : "";
    toast(a.unit === shown ? `Added ${what}${volText(a.ml, shown)}` : `Added ${what}${a.value} ${VOL_UNITS[a.unit].label} · ${volText(a.ml, shown)}`);
  },
  wateredit(f) {
    const a = readAmount(f, "amount");
    const ml = a?.ml;
    if (!(ml > 0) || !f.elements.t.value) return;
    const prev = state.raw[f.dataset.key]?.manual?.water?.[f.dataset.id];
    saveDrink(f.dataset.key, "water", f.dataset.id, { t: f.elements.t.value, ml, ...drinkTag(f.elements.drink?.value, prev) });
    closePanel();
  },
  lytes(f) {
    const key = f.dataset.key;
    const el = f.elements;
    const e = { t: el.t.value || (key === todayKey() ? nowHM() : "12:00"), n: Number(el.n.value) || 1 };
    if (el.name.value.trim()) e.name = el.name.value.trim().slice(0, 40);
    if (Number(el.mg.value) > 0) e.mg = Math.round(Number(el.mg.value));
    if (el.ml.value.trim()) {
      const a = readAmount(f, "ml");
      if (!a) return;
      e.ml = a.ml;
    }
    saveDrink(key, "lytes", f.dataset.id || drinkId(), e);
    closePanel();
    toast("Electrolytes logged");
  },
  hydration(f) {
    const next = cleanHydration(readHydrationForm(f, hydrationOf(state.goals)));
    if (!next) return;
    state.goals = { ...state.goals, hydration: next };
    const { plan, ...send } = state.goals;
    commit(() => api.putGoals(send)).then(() => flash("#hyd-settings", "Saved"));
  },
  groomskip(f) {
    const kind = f.elements.kind.value;
    if (!kind) return;
    // skipped on purpose counts as not done; didn't apply is left out of the score
    saveGroom(f.dataset.key, f.dataset.id, { skip: f.elements.reason.value.trim().slice(0, 120), ...(kind === "missed" ? { missed: true } : { na: true }) });
    closePanel();
  },
  groomitem(f) {
    const today = todayKey();
    const routine = routineOf(ctx());
    const old = f.dataset.id ? routine.items.find((x) => x.id === f.dataset.id) : null;
    const el = f.elements;
    const type = el.type.value;
    const sched = { type };
    const err = f.querySelector("[data-groom-err]");
    if (type === "days") {
      sched.days = [...f.querySelectorAll("input[name=day]:checked")].map((i) => Number(i.value));
      if (!sched.days.length) { err.textContent = "Pick at least one day."; err.hidden = false; return; }
    }
    if (type === "every") {
      sched.min = Number(el.min.value) || 1; sched.max = Math.max(sched.min, Number(el.max.value) || sched.min);
      if (el.pref.value !== "") sched.day = Number(el.pref.value);
    }
    if (type === "cycle") sched.treatments = Number(el.treatments.value) || 20;
    if (type === "asNeeded" && Number(el.everyHours.value) > 0) sched.everyHours = Number(el.everyHours.value);
    if (el.optional.checked) sched.optional = true;
    let item = old ? { ...old } : { id: newItemId(el.name.value), added: today, products: [], sched: [{ from: today, ...sched }] };
    item.name = el.name.value.trim();
    item.detail = el.detail.value.trim();
    // Moving a step to another routine remembers where it was, so past days keep their scores.
    if (old && el.section.value !== old.section) {
      const prior = (old.was || []).find((w) => w.to === today)?.section ?? old.section;
      const was = (old.was || []).filter((w) => w.to !== today);
      if (prior !== el.section.value && (old.added || "") < today) was.push({ to: today, section: prior });
      item.was = was.length ? was : undefined;
    }
    item.section = el.section.value;
    item.products = [...f.querySelectorAll("input[name=product]:checked")].map((i) => i.value);
    item.basic = el.basic.checked || undefined;
    item.pick = el.pick.checked || undefined;
    item.span = el.span.checked || undefined;
    const when = [...f.querySelectorAll("input[name=when]:checked")].map((i) => i.value);
    item.when = when.length ? when : undefined;
    item.lastDone = type === "every" && el.lastDone.value ? el.lastDone.value : undefined;
    const start = el.start.value;
    item.unlock = start === "unlock" ? (old?.unlock || UNLOCK_WINDOW) : undefined;
    item.startOn = start === "date" && el.startOn.value ? el.startOn.value : undefined;
    // A schedule change applies from today; past days keep theirs.
    const cur = old ? currentSched(old) : null;
    const same = (a, b) => JSON.stringify({ ...a, from: "" }) === JSON.stringify({ ...b, from: "" });
    if (old && !same(cur, sched)) item = withSched(item, sched, today);
    if (old && el.status) {
      const was = isOffNow(old, today);
      const want = el.status.value;
      if (want === "on" && was) item = resumeItem(item, today);
      if (want === "paused") item = pauseItem(item, today, el.until.value || gAdd(today, 7));
      if (want === "off") item = pauseItem(item, today, "");
    }
    const items = old ? routine.items.map((x) => (x.id === old.id ? item : x)) : [...routine.items, item];
    saveRoutine({ ...routine, items });
    closePanel();
    toast(old ? "Step saved" : "Step added");
  },
  product(f) {
    const el = f.elements;
    const old = f.dataset.id ? (state.library.products || []).find((x) => x.id === f.dataset.id) : null;
    const { example, ...base } = old || {};
    const p = cleanProduct({
      ...base, id: old?.id, name: el.name.value, brand: el.brand.value, category: el.category.value, purchased: el.purchased.value,
      price: el.price.value, usage: el.usage.value, replaceWhat: el.replaceWhat.value, replaceEvery: el.replaceEvery.value,
      replacedOn: el.replacedOn.value, replaceOn: el.replaceOn.value, notes: el.notes.value, archived: el.archived.checked,
      purpose: el.purpose.value, directions: el.directions.value, status: el.status.value, low: el.low.checked,
    });
    if (!p) return;
    saveProduct(p);
    // Renamed: the steps that carry its name follow, so the checklist and inventory agree.
    if (old && el.renameSteps?.checked && old.name !== p.name) {
      const low = old.name.toLowerCase();
      const routine = routineOf(ctx());
      const hit = (x) => x.products.includes(p.id) && x.name.toLowerCase().includes(low);
      if (routine.items.some(hit)) {
        const swap = (name) => { const i = name.toLowerCase().indexOf(low); return `${name.slice(0, i)}${p.name}${name.slice(i + old.name.length)}`.slice(0, 80); };
        saveRoutine({ ...routine, items: routine.items.map((x) => (hit(x) ? { ...x, name: swap(x.name) } : x)) });
      }
    }
    closePanel();
    toast("Product saved");
  },
  look(f) {
    const key = f.elements.date.value;
    if (!key) return;
    leaveDemo();
    const look = {};
    for (const [k] of LOOK_FIELDS) { const v = f.elements[k].value.trim(); if (v) look[k] = v; }
    const manual = { ...(state.raw[key]?.manual || {}) };
    if (Object.keys(look).length) manual.look = look; else delete manual.look;
    setDay(key, manual);
    commit(() => api.patchDay(key, { look: Object.keys(look).length ? look : null })).then(() => flash("#appearance", "Saved"));
  },
  async photo(f) {
    const file = f.elements.file.files[0];
    if (!file) return;
    const btn = f.querySelector("[data-photo-save]"), err = f.querySelector("[data-photo-err]");
    btn.disabled = true; btn.textContent = "Saving…"; err.hidden = true;
    try {
      const { data, width, height } = await shrinkPhoto(file, 1600);
      leaveDemo();
      const r = await api.addPhoto({ date: f.elements.date.value, pose: f.elements.pose.value, data, width, height });
      state.photos = [...(state.photos || []), r.photo];
      const album = photoDraft?.album || "body";
      setPhotoUi(ui, album, "pose", r.photo.pose); setPhotoUi(ui, album, "B", r.photo.date);
      closePanel();
      render();
      toast("Photo saved");
    } catch (e) {
      err.textContent = `Couldn't save it: ${e.message}`;
      err.hidden = false; btn.disabled = false; btn.textContent = "Save photo";
    }
  },
  recipe() {
    syncRecipe();
    const d = recipeDraft;
    const ingredients = d.ingredients.filter((g) => g.name?.trim()).map((g) => ({ ...g, kcal: g.kcal ?? 0, amount: g.amount ?? 0 }));
    if (!d.name.trim()) { alert("Give the recipe a name."); return; }
    if (!ingredients.length && !d.per100) { alert("Add at least one ingredient."); return; }
    if (ingredients.length && !(d.cookedWeight > 0) && !confirm("No cooked weight yet, so portions can't be worked out until you add it. Save anyway?")) return;
    const prev = d.id ? recipeOf(d.id) : null;
    const version = { label: d.label, ingredients, cookedWeight: d.cookedWeight, cookedEstimate: d.cookedEstimate, notes: d.notes, ...(ingredients.length ? {} : { per100: d.per100 }) };
    let r, msg;
    if (prev && d.mode === "edit") {
      r = { ...prev, name: d.name, defaultPortion: d.defaultPortion, example: false, versions: prev.versions.map((v) => (v.id === d.versionId ? { ...version, id: v.id, createdAt: v.createdAt } : v)) };
      msg = `Saved ${d.name} — portions you already logged keep their numbers`;
    } else if (prev && d.mode === "batch") {
      const nv = { ...version, id: newId("v") };
      r = { ...prev, name: d.name, defaultPortion: d.defaultPortion, example: false, versions: [...prev.versions, nv], current: nv.id };
      msg = `New batch of ${d.name} saved; earlier batches keep their numbers`;
    } else {
      r = { name: d.name, defaultPortion: d.defaultPortion, versions: [{ ...version, id: newId("v") }] };
      msg = `Saved ${d.name}`;
    }
    const clean = cleanRecipe(r);
    if (!clean) { alert("Couldn't save that recipe — check the ingredients."); return; }
    closePanel();
    if (!prev) { const c = calcState(ui, ctx()); c.rows.push({ id: clean.id, grams: clean.defaultPortion }); saveCalc(ui); }
    saveRecipe(clean, msg);
  },
  exgroups(f) {
    const groups = { ...(state.goals.exerciseGroups || {}) };
    for (let i = 0; f.elements[`gk-${i}`]; i++) {
      const k = f.elements[`gk-${i}`].value, v = f.elements[`g-${i}`].value;
      if (v) groups[k] = v; else delete groups[k];
    }
    state.goals = { ...state.goals, exerciseGroups: groups };
    const { plan, ...send } = state.goals;
    commit(() => api.putGoals(send)).then(() => flash("#overload", "Saved"));
  },
  goals(f) {
    const next = { ...state.goals };
    for (const k of Object.keys(DEFAULT_GOALS)) {
      if (k === "tracked" || !f.elements[k]) continue;
      if (typeof DEFAULT_GOALS[k] === "string") { next[k] = f.elements[k].value || DEFAULT_GOALS[k]; continue; }
      const v = Number(f.elements[k].value);
      if (Number.isFinite(v)) next[k] = v;
    }
    // The success zone moves with the calorie target (same width) unless you changed the zone too.
    const prev = state.goals;
    if (next.kcalTarget !== prev.kcalTarget && next.kcalLow === prev.kcalLow && next.kcalHigh === prev.kcalHigh) {
      const d = next.kcalTarget - prev.kcalTarget;
      next.kcalLow += d; next.kcalHigh += d;
    }
    if (next.kcalLow > next.kcalHigh) [next.kcalLow, next.kcalHigh] = [next.kcalHigh, next.kcalLow];
    if (f.elements.heightFt) {
      const ft = Number(f.elements.heightFt.value) || 0, inch = Number(f.elements.heightInch.value) || 0;
      next.heightIn = ft || inch ? Math.round((ft * 12 + inch) * 10) / 10 : 0;
    }
    next.tracked = [...f.querySelectorAll("input[name=tracked]:checked")].map((i) => i.value).filter((id) => GOAL_IDS.includes(id));
    if (f.elements.wk_steps_target) next.weekly = cleanWeeklyGoals(weeklyFromForm(readWeeklyGoals(f), prev));
    state.goals = next;
    const { plan, ...send } = next;
    commit(() => api.putGoals(send)).then(() => flash("#sec-goals", "Saved"));
  },
  async review(f) {
    const all = [...f.querySelectorAll("input[name=keep]")];
    const keep = all.filter((i) => i.checked).map((i) => i.value);
    const reject = all.filter((i) => !i.checked).map((i) => i.value);
    if (!confirm(`Keep ${keep.length} day${keep.length === 1 ? "" : "s"} as yours and set aside ${reject.length}?`)) return;
    const r = await api.review({ keep, reject }).catch(failed);
    if (!r) return;
    await reload();
    flash("#sec-data", `Done — ${keep.length} kept, ${reject.length} set aside.`);
  },
  async token(f) {
    const name = f.elements.name.value.trim() || "iPhone";
    const r = await api.createToken(name).catch(failed);
    if (!r) return;
    revealed[r.id] = r.token; // shown in full so it can be copied straight away
    await reload();
  },
  async password(f) {
    const next = f.elements.next.value, confirmPw = f.elements.confirm.value;
    const err = (msg) => {
      const el = f.querySelector("[data-err]");
      el.textContent = msg;
      el.hidden = !msg;
    };
    if (next.length < 8) return err("Use at least 8 characters.");
    if (next !== confirmPw) return err("The two new passwords don't match.");
    err("");
    try {
      await api.changePassword(f.elements.current?.value ?? "", next);
    } catch (e) {
      return err(e.message);
    }
    await reload();
    flash("#sec-security", "Password saved. Other devices are signed out.");
  },
};

/* ── Ash HQ: departments plug their pages, actions and forms in (js/hq/registry.js) ── */
/** Run an action by name, as if its button were pressed (quick add, the palette). */
function runAct(act, data = {}) {
  const fn = ACTS[act];
  if (!fn) return;
  const el = document.createElement("button");
  for (const [k, v] of Object.entries(data)) el.dataset[k] = v;
  const r = fn(el);
  if (r === false || r instanceof Promise || act === "log") return;
  keepUi();
  render();
}
initHQ({
  state: () => state, ctx, render, commit, openPanel, closePanel, refreshPanel, panel: () => panel, toast, leaveDemo, api,
  runAct, setRouteParams, keepUi, ui, exportDoc, download, refreshCopy, deliver, refresh: async () => { await refresh(); render(); },
  conflicts, dropConflict, enforceLocalPrivacy, discardAllUnsent,
  /** Apply an edit that clashed, on purpose: sent without a base version, so it replaces what's there. */
  applyConflict: async (kind, id) => {
    const c = conflicts().find((x) => x.kind === kind && x.rec.id === id);
    if (!c) return false;
    const r = await deliver(putRecord(kind, c.rec, { force: true }), { key: `${kind}:${id}` });
    if (r === "saved") { dropConflict(kind, id); await refresh().catch(() => {}); render(); }
    return r;
  },
});
initShell();
setPageNotices(demoBanner); // Ash HQ pages show the same recovery, storage and sample notices as Health's
setPageHints(pageHint); // and, now and then, one suggestion about what you just did there (Setup Center)
// After initShell, so the shell's own actions (palette, quick add) are included.
Object.assign(PAGES, R.pages);
ACTS["save-signin"] = () => { window.open("/login", "_blank", "noopener"); return false; }; // a lost session: sign in elsewhere, keep this page's unsaved changes
for (const [k, fn] of Object.entries(R.acts)) if (!ACTS[k]) ACTS[k] = fn;
for (const [k, fn] of Object.entries(R.forms)) if (!FORMS[k]) FORMS[k] = fn;
// Forms that only hold live controls: Enter must not submit them (inline handlers are blocked by the CSP).
for (const k of ["fc", "grocery"]) if (!FORMS[k]) FORMS[k] = () => {};
// Department pages not built yet get an honest placeholder rather than bouncing to the overview.
for (const d of DEPARTMENTS) for (const pg of d.pages) if (!PAGES[pg.id]) PAGES[pg.id] = soonPage(pg, d);

// Controls that act as you type or change them: data-act-input / data-act-change name an ACTS entry (search boxes, sorts, switches).
for (const root of [view, paneldlg]) {
  root.addEventListener("input", (e) => { const a = e.target.closest?.("[data-act-input]")?.dataset.actInput; if (a && ACTS[a]) { const r = ACTS[a](e.target); if (r !== false) render(); } });
  root.addEventListener("change", (e) => { const a = e.target.closest?.("[data-act-change]")?.dataset.actChange; if (a && ACTS[a]) { const r = ACTS[a](e.target); if (r !== false) render(); } });
}

view.addEventListener("submit", (e) => {
  const f = e.target.closest("[data-form]");
  if (!f || !FORMS[f.dataset.form]) return;
  e.preventDefault();
  submitOnce(f);
});

view.addEventListener("change", async (e) => {
  if (e.target.id !== "importfile") return;
  const file = e.target.files[0];
  if (!file) return;
  try {
    const text = await file.text();
    // an encrypted export: the server opens it with the passphrase you type (never stored)
    let sealed = null;
    try { const o = JSON.parse(text); if (o?.format === "ash-hq/sealed-export-1") sealed = o; } catch { /* readExport explains */ }
    if (sealed) {
      const { askSecret } = await import("./hq/authui.js");
      const passphrase = await askSecret({ title: "Encrypted export", text: `Taken ${esc(new Date(sealed.takenAt).toLocaleString())}. Type the passphrase it was saved with.`, button: "Open and import" });
      if (!passphrase) return;
      if (!confirm("Import this encrypted export?\n\nEvery stored Health day is replaced by the file's days; records are added or updated, and nothing else is removed. What's here now is backed up first, so you can undo this from Settings → Backups.")) return;
      const r = await api.importAll({ sealed, passphrase });
      await reload();
      toast(`Imported ${holdsText({ days: r.days, records: r.items })}`);
      return;
    }
    const next = readExport(text);
    const held = measure(next);
    const what = holdsText({ days: held.days, records: held.records });
    const ask = next.partial
      ? `Add the ${what} in this file (${(next.departments || []).join(", ") || "part of Ash HQ"})?\n\nRecords already here with the same id are updated; nothing else is removed. What's here now is backed up first.`
      : `Import this file (${what})?\n\nEvery stored Health day is replaced by the file's days; records are added or updated, and nothing else is removed. What's here now is backed up first, so you can undo this from Settings → Backups.`;
    if (!confirm(ask)) return;
    const r = await api.importAll(next);
    await reload();
    toast(`Imported ${holdsText({ days: r.days, records: r.items })}`);
  } catch (err) {
    alert(`Couldn't import that file: ${err.message}`);
  }
});

/* Exploring sample data: a save's "Saved" would be untrue, because the change stayed in the tab (js/store.js refused
   it). Only these sections save for real while exploring: API keys and the password. */
const SAVES_WHILE_EXPLORING = new Set(["#sec-food", "#sec-security"]);
function flash(section, msg) {
  const el = document.querySelector(`${section} [data-saved]`);
  if (!el) return;
  const sample = state.explore && !SAVES_WHILE_EXPLORING.has(section);
  el.textContent = sample ? "Kept in this tab, not saved (sample data)" : msg;
  el.classList.toggle("is-sample", sample);
  el.hidden = false;
  setTimeout(() => { el.hidden = true; }, 4000);
}

watchTheme(() => render());
let booted = false;
try {
  await refresh();
  booted = true;
  replayUnsent(); // Sprint 11 §28: edits an earlier visit couldn't send
} catch (err) {
  if (err.message !== "Signed out") view.innerHTML = `<div class="banner"><span><b>Couldn't reach the server.</b> ${esc(err.message)}</span></div>`;
}
// Always draw once everything has loaded: something may have drawn mid-load (the push check on Settings).
if (booted || !view.firstElementChild) render();

// Pick up Apple Health syncs that land while the page is open.
document.addEventListener("visibilitychange", async () => {
  // Never redraw under something you're typing into.
  if (document.visibilityState !== "visible" || document.querySelector("dialog[open]")) return;
  try { await refresh(); render(); } catch { /* keep what's on screen */ }
});
