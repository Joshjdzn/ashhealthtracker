/* Voice input, website-wide: it listens until you press Stop.

   Browsers end a speech-recognition session on their own (after a pause, after about a minute, on a network hiccup,
   when the page goes to the background). This module hides that: when a session ends and you haven't pressed Stop, it
   starts the next one and keeps the words already heard. There is no time limit and no "stop when you stop talking".

   What ends listening: your Stop (the button that started it, or the Listening bar's Stop), or starting the microphone
   somewhere else. A browser refusal (no permission, no microphone) before anything was heard ends it with a message.
   If the browser refuses a restart later (iOS can, after a call or in the background), listening doesn't end: the bar
   says so and offers "Tap to keep listening", because only your tap can reopen the microphone there.

   While listening, one Listening bar with a Stop button stays on screen on every page (the owner's rule: deliberate
   recording, always visible). Ash HQ never keeps audio: the browser turns speech into text (in some browsers through
   the browser maker's speech service) and only the text reaches the page.

   Every voice feature uses listen(); none starts SpeechRecognition itself (test/listen.test.js checks). */
import { R, H } from "./registry.js";

/** Consent key. v2: the explanation changed from "about 20 seconds" to "until you press Stop", so it's asked once more. */
export const MIC_OK = "ash.mic.ok.v2";
export const MIC_CONSENT = "Use your voice?\n\nYour browser asks to use the microphone. Ash HQ keeps listening until you press Stop, and a Listening bar with a Stop button stays on screen the whole time, on every page.\n\nIn some browsers the speech is turned into text by the browser maker's service (Google for Chrome, Apple for Safari). Ash HQ keeps only the text, never audio.";

const join = (...parts) => parts.map((p) => String(p || "").trim()).filter(Boolean).join(" ");

/**
 * One session's results → { final, interim }. Tolerates browsers that repeat a finished phrase or send the whole
 * transcript again as a new result (iOS Safari with continuous listening) so words aren't doubled.
 * `list` is [{ t: transcript, final: boolean }] in the browser's order.
 */
export function mergeResults(list) {
  let fin = "", prev = "";
  const interim = [];
  for (const r of list || []) {
    const t = String(r?.t || "").trim();
    if (!t) continue;
    if (!r.final) { interim.push(t); continue; }
    if (t === prev) continue; // the same phrase again
    if (fin && t.startsWith(fin)) fin = t; // the whole transcript so far, resent
    else if (t.length >= 12 && fin.endsWith(t)) { /* a long phrase already at the end */ }
    else fin = join(fin, t);
    prev = t;
  }
  return { final: fin, interim: interim.join(" ") };
}

/** How long to wait before the next session, given how many sessions in a row ended at once with nothing heard. */
export const restartDelay = (quick) => (quick <= 1 ? 0 : Math.min(250 * 2 ** (quick - 2), 4000));
/** Errors that mean the microphone can't be used at all (only fatal on the first start). */
export const FATAL = new Set(["not-allowed", "service-not-allowed", "audio-capture", "language-not-supported", "bad-grammar"]);
const REFUSED = { "not-allowed": "The microphone isn't allowed for this site. You can still type, or use your keyboard's dictation.", "service-not-allowed": "The microphone isn't allowed for this site. You can still type, or use your keyboard's dictation.", "audio-capture": "No microphone was found.", "language-not-supported": "Your browser can't recognise speech in this language." };

const SRC = () => (typeof window !== "undefined" && (window.SpeechRecognition || window.webkitSpeechRecognition)) || null;
export const canListen = () => !!SRC();

let cur = null; // the one listening session: browsers allow one microphone recognizer at a time
/** Which feature is listening ("ask", "capture", …), or null. */
export const listening = () => cur?.owner || null;
/** Stop listening (as if Stop were pressed). */
export const stopListening = (reason = "stopped") => { cur?.finish(reason); };

/** Ask once per device (the explanation above). Returns false if you said no. */
export function micConsent() {
  let ok = false;
  try { ok = localStorage.getItem(MIC_OK) === "1"; } catch { /* ask */ }
  if (ok) return true;
  if (!confirm(MIC_CONSENT)) return false;
  try { localStorage.setItem(MIC_OK, "1"); } catch { /* fine */ }
  return true;
}

/**
 * Start listening. It keeps going until stopListening(), the bar's Stop, or another listen().
 * owner: who's listening (buttons with data-mic-owner="<owner>" show as on). label: shown in the bar.
 * prefix: text already typed, kept in front. onText(text): every update. onDone(text, reason): reason is "stopped"
 * (you pressed Stop), "replaced" (the microphone started elsewhere) or "error" (refused on the first start).
 */
export function listen({ owner, label = "", prefix = "", lang, onText, onDone } = {}) {
  const Rec = SRC();
  if (!Rec) return false;
  if (cur) cur.finish("replaced");
  const s = { owner, label, committed: String(prefix || "").trim(), session: { final: "", interim: "" }, rec: null, want: true, quick: 0, sessionAt: 0, heard: false, timer: 0, safety: 0, state: "listening", since: Date.now(), sessions: 0, everHeard: false, ended: false, reason: "stopped", fatal: null };
  const text = () => join(s.committed, s.session.final, s.session.interim);
  const keep = () => { s.committed = text(); s.session = { final: "", interim: "" }; }; // words survive a session ending, finished or not
  function done() {
    if (s.ended) return;
    s.ended = true; clearTimeout(s.timer); clearTimeout(s.safety);
    if (cur === s) cur = null;
    sync();
    if (s.fatal) H.toast(REFUSED[s.fatal] || "The microphone stopped working.");
    onDone?.(s.committed, s.fatal ? "error" : s.reason);
  }
  function again(extra = 0) { clearTimeout(s.timer); s.timer = setTimeout(begin, restartDelay(s.quick + extra)); }
  function begin() {
    if (!s.want || s.ended) return;
    if (typeof document !== "undefined" && document.hidden) { s.state = "paused"; sync(); return; } // resumes when you come back
    const r = new Rec();
    s.rec = r; s.session = { final: "", interim: "" }; s.sessionAt = Date.now(); s.heard = false; s.sessions++;
    r.lang = lang || (typeof navigator !== "undefined" && navigator.language) || "en-US";
    r.interimResults = true; r.continuous = true; r.maxAlternatives = 1;
    r.onresult = (e) => {
      if (r !== s.rec) return;
      s.session = mergeResults(Array.from(e.results || [], (x) => ({ t: x[0]?.transcript, final: !!x.isFinal })));
      s.heard = true; s.everHeard = true; s.quick = 0; s.state = "listening";
      onText?.(text()); sync();
    };
    r.onerror = (e) => {
      if (r !== s.rec) return;
      const err = e?.error || "";
      if (FATAL.has(err)) {
        if (s.sessions === 1 && !s.everHeard) { s.fatal = err; s.want = false; } // refused before anything was heard: say why and end
        else { s.state = "tap"; s.blocked = true; } // a restart was refused: wait for a tap, don't end
      } else if (err === "network") s.state = "reconnecting";
      // "no-speech" and "aborted" just end the session; onend starts the next one
    };
    r.onstart = () => { if (r === s.rec) { if (s.state !== "reconnecting") s.state = "listening"; sync(); } };
    r.onend = () => {
      if (r !== s.rec) return;
      keep(); s.rec = null;
      if (!s.want) return done();
      if (s.blocked) { s.blocked = false; sync(); return; } // waiting for "Tap to keep listening"
      s.quick = !s.heard && Date.now() - s.sessionAt < 1500 ? s.quick + 1 : 0;
      again(); sync();
    };
    try { r.start(); } catch { s.rec = null; s.quick++; again(1); }
    sync();
  }
  s.begin = begin;
  s.finish = (reason = "stopped") => {
    if (s.ended) return;
    s.want = false; s.reason = reason; clearTimeout(s.timer);
    if (!s.rec) return done();
    try { s.rec.stop(); } catch { /* already ending */ }
    // the browser sends its last words, then ends; if it never says it ended, finish anyway
    s.safety = setTimeout(() => { if (!s.ended) { keep(); s.rec = null; done(); } }, 1500);
  };
  cur = s;
  begin();
  return true;
}

/* ── the Listening bar: one, global, on every page while listening ── */
const STATE = { listening: "Listening", reconnecting: "Reconnecting…", paused: "Paused in the background", tap: "Microphone paused" };
let tick = 0;
const clock = (ms) => { const t = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`; };
function bar() {
  if (typeof document === "undefined") return null;
  let el = document.getElementById("lsn");
  if (!el) {
    el = document.createElement("div");
    el.id = "lsn"; el.className = "lsn"; el.hidden = true;
    if (typeof el.showPopover === "function") el.setAttribute("popover", "manual"); // above open dialogs (top layer)
    el.innerHTML = `<span class="lsn-dot" aria-hidden="true"></span><span class="lsn-main"><span class="lsn-state" role="status" aria-live="polite"></span><span class="lsn-heard"></span></span><span class="lsn-time" aria-hidden="true"></span><button type="button" class="btn sm lsn-resume" data-act="listen-resume" hidden>Tap to keep listening</button><button type="button" class="btn sm lsn-stop" data-act="listen-stop">Stop</button>`;
    document.body.appendChild(el);
  }
  return el;
}
/* A modal dialog makes everything outside it inert, and one opened after the bar would cover it. So while a modal is
   open the bar lives inside the topmost one (a top-layer popover is still placed against the screen, not the dialog),
   and it's raised again whenever a dialog opens or closes. */
function hostFor() {
  let host = document.body;
  for (const d of document.querySelectorAll("dialog[open]")) { try { if (d.matches(":modal")) host = d; } catch { /* no :modal: stay in body */ } }
  return host;
}
/* Centred over the page column (beside the sidebar or rail), or over the screen when it's inside a dialog. */
function place(el) {
  const v = el.parentNode === document.body && document.getElementById("view");
  const r = v && v.getBoundingClientRect();
  if (r && r.width) el.style.setProperty("--lsn-x", `${Math.round(r.left + r.width / 2)}px`); else el.style.removeProperty("--lsn-x");
}
function raise(el) {
  const host = hostFor();
  if (el.parentNode !== host) host.appendChild(el); // moving a popover closes it; it's reopened just below
  place(el);
  try { if (el.matches(":popover-open")) el.hidePopover(); el.showPopover(); } catch { /* no popover support: a fixed bar */ }
}
function lower(el) { try { if (el.popover && el.matches(":popover-open")) el.hidePopover(); } catch { /* fine */ } }
let mo = null;
function watchDialogs(on) {
  if (typeof MutationObserver === "undefined") return;
  if (!on) { mo?.disconnect(); mo = null; return; }
  if (mo) return;
  mo = new MutationObserver((list) => { const el = document.getElementById("lsn"); if (cur && el && list.some((m) => m.target.tagName === "DIALOG")) raise(el); });
  mo.observe(document.body, { subtree: true, attributes: true, attributeFilter: ["open"] });
}
/** Bring the bar and every mic button in line with what's happening. */
export function sync() {
  if (typeof document === "undefined") return;
  for (const b of document.querySelectorAll("[data-mic-owner]")) {
    const on = !!cur && b.dataset.micOwner === cur.owner;
    b.classList.toggle("on", on); b.setAttribute("aria-pressed", on ? "true" : "false");
    if (b.dataset.micLabel) b.setAttribute("aria-label", on ? "Stop listening" : b.dataset.micLabel);
  }
  const el = bar(); if (!el) return;
  if (!cur) { el.hidden = true; lower(el); if (el.parentNode !== document.body) document.body.appendChild(el); document.documentElement.classList.remove("is-listening"); clearInterval(tick); tick = 0; watchDialogs(false); return; }
  el.hidden = false; document.documentElement.classList.add("is-listening");
  if (el.parentNode !== hostFor() || (el.popover && !el.matches(":popover-open"))) raise(el);
  watchDialogs(true);
  el.dataset.state = cur.state;
  el.querySelector(".lsn-state").textContent = `${STATE[cur.state] || STATE.listening}${cur.label ? ` · ${cur.label}` : ""}`;
  const heard = join(cur.committed, cur.session.final, cur.session.interim);
  el.querySelector(".lsn-heard").textContent = heard ? `“…${heard.slice(-70)}”` : cur.state === "listening" ? "Speak whenever you're ready. Pauses are fine." : "";
  el.querySelector(".lsn-resume").hidden = cur.state !== "tap";
  const t = el.querySelector(".lsn-time"); t.textContent = clock(Date.now() - cur.since);
  if (!tick) tick = setInterval(() => { const x = document.querySelector("#lsn .lsn-time"); if (cur && x) x.textContent = clock(Date.now() - cur.since); }, 1000); // a display clock, not a limit
}

R.acts["listen-stop"] = () => { stopListening("stopped"); return false; };
R.acts["listen-resume"] = () => { if (cur && !cur.rec) { cur.state = "listening"; cur.quick = 0; cur.begin(); } return false; }; // your tap reopens the microphone
if (typeof document !== "undefined") {
  globalThis.addEventListener?.("resize", () => { const el = document.getElementById("lsn"); if (cur && el) place(el); });
  document.addEventListener("visibilitychange", () => { if (cur && !document.hidden && !cur.rec && cur.state !== "tap") { cur.state = "listening"; cur.begin(); } });
}
(R.onDraw = R.onDraw || []).push(() => sync()); // a redraw keeps the mic buttons showing the truth
