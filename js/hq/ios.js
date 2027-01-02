/* Ash HQ · Sprint 09 addendum: Apple-first touches a web app can do without native code.

   - Platform classes: is-ios, is-standalone (installed on the home screen), so styles can allow for the status bar,
     the Dynamic Island and the home indicator (safe areas).
   - The keyboard: while it's open on a phone the bottom tab bar steps aside and sheets fit the visible area.
   - Haptics: a light tap on completing things, where the browser offers one (Android's vibration; Safari on iOS 18
     gives a tick when a switch control changes). Per device; Settings → General → Display.
   - The app icon badge: the unread notification count, where the browser supports badges (an installed web app on
     iOS 16.4+ with notifications allowed, and installed Chrome or Edge apps).
   - Actions by address, for Apple Shortcuts, Siri and home-screen bookmarks: #/do?a=water&ml=250 and the like.
     Opening one never changes anything by itself: it shows what it would do, and one tap confirms.
   - Share Target: text or a link shared to Ash HQ (where the system supports it) arrives as a capture to review.
   - Camera: the document editor can take a photo directly.
   Nothing here needs an Apple Developer account. What does need a native app is listed in
   docs/APPLE_INTEGRATION_ROADMAP.md. */
import { R, H, list, saveRecord } from "./registry.js";
import { esc, icon, header, money } from "./kit.js";
import { hqOf } from "./records.js";

const html = typeof document !== "undefined" ? document.documentElement : null;
export const isIOS = () => typeof navigator !== "undefined" && (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
export const isStandalone = () => typeof matchMedia === "function" && (matchMedia("(display-mode: standalone)").matches || navigator.standalone === true);

if (html) {
  html.classList.toggle("is-ios", isIOS());
  html.classList.toggle("is-standalone", isStandalone());
  matchMedia?.("(display-mode: standalone)").addEventListener?.("change", () => html.classList.toggle("is-standalone", isStandalone()));
  // the keyboard: how much of the screen is left above it
  const vv = typeof visualViewport !== "undefined" ? visualViewport : null;
  const fit = () => {
    if (!vv) return;
    const hidden = Math.max(0, innerHeight - vv.height - vv.offsetTop);
    html.style.setProperty("--vvh", `${Math.round(vv.height)}px`);
    html.classList.toggle("kb-open", hidden > 120 && (matchMedia("(any-pointer: coarse)").matches || isIOS()));
  };
  vv?.addEventListener("resize", fit); vv?.addEventListener("scroll", fit); fit();
  // a field in a sheet stays in view above the keyboard
  document.addEventListener("focusin", (e) => {
    const t = e.target;
    if (!t?.matches?.("input, textarea, select") || !t.closest("dialog[open]") || !matchMedia("(any-pointer: coarse)").matches) return;
    setTimeout(() => t.scrollIntoView?.({ block: "center", behavior: "smooth" }), 280);
  });
}

/* ── haptics ── */
const HAPTIC_KEY = "ash-haptics";
export const hapticsOn = () => { try { return localStorage.getItem(HAPTIC_KEY) !== "off"; } catch { return true; } };
export const hapticsSupported = () => typeof navigator !== "undefined" && (typeof navigator.vibrate === "function" || isIOS());
export function setHaptics(on) { try { if (on) localStorage.removeItem(HAPTIC_KEY); else localStorage.setItem(HAPTIC_KEY, "off"); } catch {} }
/** A light tap. Call it from inside a tap or click (browsers only allow it then). */
export function haptic(kind = "light") {
  if (!hapticsOn() || typeof document === "undefined") return;
  if (typeof navigator.vibrate === "function") { try { navigator.vibrate(kind === "success" ? [8, 40, 8] : 8); } catch {} return; }
  if (!isIOS()) return;
  // Safari (iOS 18+) ticks when a switch control changes; a hidden one gives the same feedback
  const label = document.createElement("label"), input = document.createElement("input");
  input.type = "checkbox"; input.setAttribute("switch", ""); label.setAttribute("aria-hidden", "true"); label.style.cssText = "position:fixed;opacity:0;pointer-events:none;width:1px;height:1px;left:-9px;top:-9px";
  label.appendChild(input); document.body.appendChild(label); label.click(); label.remove();
}
// the moments that earn one: ticking something off, logging, saving
const HAPTIC_ON = '[data-act="task-done"], [data-act="habit-tick"], [data-act="water-add"], [data-act="quick-run"], [data-act="pri-toggle"], .rcheck, .pri-chk, .lxe-done, [data-act="do-confirm"], #log .lsave, dialog[open] button.primary[type="submit"], dialog[open] form button.primary:not([type])';
if (typeof document !== "undefined") document.addEventListener("click", (e) => { if (e.target?.closest?.(HAPTIC_ON)) haptic(); }, true);

/* ── the app icon badge: unread notifications ── */
let badgeWas = -1;
R.onDraw = R.onDraw || [];
R.onDraw.push((ctx) => {
  if (typeof navigator === "undefined" || typeof navigator.setAppBadge !== "function") return;
  const n = Number(ctx?.state?.notifs?.unread) || 0;
  if (n === badgeWas) return;
  badgeWas = n;
  (n ? navigator.setAppBadge(n) : navigator.clearAppBadge?.())?.catch?.(() => {});
});

/* ── actions by address (Shortcuts, Siri, bookmarks): always confirmed with one tap ── */
const num = (v, lo, hi) => { const n = Number(v); return Number.isFinite(n) && n >= lo && n <= hi ? n : null; };
const txt = (v, n) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
/** What each address does. plan(params, ctx) → { title, detail, ico, run(): makes the change (or opens the editor to finish it) } | { error } */
export const DO_ACTIONS = {
  water: { label: "Log water", eg: "#/do?a=water&ml=250", plan: (p) => { const ml = num(p.ml ?? 250, 1, 3000); return ml == null ? { error: "Water needs an amount in ml (1 to 3000)" } : { title: `Log ${ml} ml of water`, detail: "Added to today's hydration, at the current time.", ico: "water", run: () => H.runAct("water-add", { ml: String(Math.round(ml)) }) }; } },
  weight: { label: "Log weight", eg: "#/do?a=weight&lb=162.4", plan: (p) => { const lb = p.lb == null ? null : num(p.lb, 40, 800); if (p.lb != null && lb == null) return { error: "Weight needs a number of pounds" }; return { title: lb ? `Log ${lb} lb` : "Log today's weight", detail: "Opens today's log with the weight filled in, so you can check it and save.", ico: "scale", run: () => { H.runAct("log"); if (lb) setTimeout(() => { const i = document.querySelector('#log input[name="weight"]'); if (i) { i.value = String(lb); i.dispatchEvent(new Event("input", { bubbles: true })); } }, 60); } }; } },
  workout: { label: "Log a workout", eg: "#/do?a=workout", plan: () => ({ title: "Log a workout", detail: "Opens the workout log.", ico: "dumbbell", run: () => H.runAct("workout-open") }) },
  food: { label: "Log food", eg: "#/do?a=food", plan: () => ({ title: "Log food", detail: "Opens the food search for today.", ico: "fork", run: () => H.runAct("food-add") }) },
  expense: { label: "Record an expense", eg: "#/do?a=expense&amount=12.50&merchant=Coffee", plan: (p, ctx) => {
    const amt = p.amount == null ? null : num(p.amount, 0.01, 1e7);
    if (p.amount != null && amt == null) return { error: "The amount needs to be a number" };
    const merchant = txt(p.merchant, 120), cur = hqOf(ctx.state).wealth.currency;
    return { title: amt ? `Record ${money(amt, cur)}${merchant ? ` at ${merchant}` : ""}` : "Record an expense", detail: "Opens a new expense with these details so you can check and save it.", ico: "receipt",
      run: () => H.runAct("hq-new", { kind: "txn", preset: JSON.stringify({ kind: "expense", date: ctx.today, ...(amt ? { amount: -amt } : {}), ...(merchant ? { merchant } : {}) }) }) };
  } },
  task: { label: "Add a task", eg: "#/do?a=task&title=Call%20the%20dentist", plan: (p) => { const title = txt(p.title, 200); return { title: title ? `Add the task “${title}”` : "Add a task", detail: "Opens a new task so you can check and save it.", ico: "tasks", run: () => H.runAct("hq-new", { kind: "task", preset: JSON.stringify(title ? { title } : {}) }) }; } },
  habit: { label: "Tick a habit", eg: "#/do?a=habit&name=Meditate", plan: (p, ctx) => {
    const name = txt(p.name, 80).toLowerCase();
    const h = list(ctx.state, "habit").find((x) => !x.paused && String(x.title || x.name || "").toLowerCase() === name);
    if (!h) return { error: name ? `No active habit is called “${txt(p.name, 80)}”` : "Say which habit: name=…" };
    if (h.link) return { error: `${h.title || h.name} is ticked from your records, not by hand` };
    if (h.log?.[ctx.today]) return { error: `${h.title || h.name} is already done today` };
    return { title: `Mark ${h.title || h.name} done today`, detail: "Ticks it for today, as if you tapped it on the Habits page.", ico: "repeat", run: () => H.runAct("habit-tick", { id: h.id }) };
  } },
  capture: { label: "Capture a thought", eg: "#/do?a=capture&text=Book%20a%20table", plan: (p) => { const text = txt(p.text, 2000); return text ? { title: "Save to Captures", detail: text, ico: "capture", run: () => { saveRecord("capture", { text, status: "inbox", suggested: "note" }, { silent: true }); H.toast("Saved to Captures"); } } : { error: "Nothing to capture: add text=…" }; } },
};
R.pages.do = {
  title: "Confirm",
  render: (ctx) => {
    const p = ctx.params || {}, def = DO_ACTIONS[p.a];
    const plan = def ? def.plan(p, ctx) : { error: p.a ? `Ash HQ doesn't know the action “${txt(p.a, 30)}”` : "No action given" };
    return `${header(ctx, { title: "Confirm", sub: "From a shortcut or a link. Nothing changes until you confirm." })}
      <section class="card do-card" aria-live="polite">
        ${plan.error ? `<div class="do-b"><span class="do-i bad">${icon("alert")}</span><div><p class="do-t" role="heading" aria-level="2">That can't be done from here</p><p>${esc(plan.error)}</p></div></div><div class="do-a"><a class="btn" href="#/overview">Go to the overview</a></div>`
          : `<div class="do-b"><span class="do-i">${icon(plan.ico)}</span><div><p class="do-t" role="heading" aria-level="2">${esc(plan.title)}</p><p>${esc(plan.detail)}</p></div></div>
             <div class="do-a"><a class="btn" href="#/overview">Not now</a><button type="button" class="btn primary" data-act="do-confirm" data-focus>${icon("check")}<span>Confirm</span></button></div>`}
      </section>
      <p class="hint small do-h">Set these up in Apple Shortcuts with “Open URLs”, then say the shortcut's name to Siri. The list is in Settings → General → Shortcuts and Siri.</p>`;
  },
};
R.acts["do-confirm"] = () => {
  const ctx = H.ctx(), p = ctx.params || {}, plan = DO_ACTIONS[p.a]?.plan(p, ctx);
  if (!plan || plan.error) return false;
  location.replace("#/overview"); // so Back doesn't offer to do it twice
  setTimeout(() => plan.run(), 30);
  return false;
};

/* ── Share Target (the manifest's share_target): shared text or links arrive here to review ── */
if (typeof location !== "undefined" && /[?&]share_(title|text|url)=/.test(location.search)) {
  const q = new URLSearchParams(location.search);
  const text = [q.get("share_title"), q.get("share_text"), q.get("share_url")].filter(Boolean).join(" — ").slice(0, 2000);
  history.replaceState(null, "", `/#/do?a=capture&text=${encodeURIComponent(text)}`);
}

/* ── the camera, for documents and receipts: a photo goes into the editor's file field ── */
if (typeof document !== "undefined") document.addEventListener("change", (e) => {
  const cam = e.target;
  if (!cam?.matches?.("input[data-cam-for]") || !cam.files?.length) return;
  const main = cam.closest("form")?.querySelector(`input[type="file"][name="${CSS.escape(cam.dataset.camFor)}"]`);
  if (!main) return;
  try { const dt = new DataTransfer(); dt.items.add(cam.files[0]); main.files = dt.files; main.dispatchEvent(new Event("change", { bubbles: true })); H.toast("Photo added"); } catch { H.toast("This browser couldn't attach the photo; choose it with the file button instead"); }
});
/** A "Take a photo" button that fills the file field `name` (phones and tablets with a camera). */
export const cameraButton = (name) => `<label class="btn sm cam-btn">${icon("camera")}<span>Take a photo</span><input type="file" accept="image/*" capture="environment" data-cam-for="${esc(name)}" hidden></label>`;
// Sprint 12: its own id (it shared "scan" with the reader in scanview.js, so Quick add showed two identical buttons)
R.quick.push({ id: "doc-photo", label: "Keep a document photo", icon: "camera", dept: "lifestyle", act: "doc-scan", words: "camera photo document keep passport id insurance file" });
R.acts["doc-scan"] = () => {
  R.acts["doc-new"]?.();
  // same tap: open the camera straight away where the browser allows it
  setTimeout(() => document.querySelector('#paneldlg input[data-cam-for]')?.click(), 0);
  return false;
};

/* ── Settings → General: Shortcuts and Siri, haptics and the badge, on this device ── */
export function appleSettingsCard() {
  const base = typeof location !== "undefined" ? location.origin : "";
  const rows = Object.entries(DO_ACTIONS).map(([, d]) => `<li><b>${esc(d.label)}</b><code>${esc(base + "/" + d.eg)}</code><button type="button" class="btn sm ghost" data-act="do-copy" data-v="${esc(base + "/" + d.eg)}">${icon("copy")}<span>Copy</span></button></li>`).join("");
  return `<section class="card sc" id="sec-appleweb">
    <h2 data-ico="spark">iPhone, iPad and Mac</h2>
    <p class="hint">${isStandalone() ? "Ash HQ is running as an installed app on this device." : "Add Ash HQ to the home screen (Safari → Share → Add to Home Screen) for a full-screen app, notifications and the icon badge."}</p>
    ${hapticsSupported() ? `<label class="chk hq-chk"><input type="checkbox" data-act="haptics-set"${hapticsOn() ? " checked" : ""}><i></i>Haptic feedback on this device (a light tap when you tick or save something)</label>` : ""}
    <p class="hint small">Icon badge: ${typeof navigator !== "undefined" && typeof navigator.setAppBadge === "function" ? "shows your unread notifications." : "not available in this browser (on iPhone it needs the installed app with notifications allowed)."}</p>
    <h3 class="sub-h">Shortcuts and Siri</h3>
    <p class="hint small">In the Shortcuts app, make a shortcut with “Open URLs” and one of these addresses; change the numbers or words after = to suit. Name it (“Log water”) and Siri runs it. Ash HQ opens and asks you to confirm: an address never changes anything by itself.</p>
    <ul class="do-list">${rows}</ul>
  </section>`;
}
R.acts["haptics-set"] = (el) => { setHaptics(el.checked); if (el.checked) haptic(); H.toast(el.checked ? "Haptics on for this device" : "Haptics off for this device"); };
R.acts["do-copy"] = (el) => { navigator.clipboard?.writeText(el.dataset.v).then(() => H.toast("Copied"), () => H.toast("Couldn't copy: select the address instead")); return false; };
