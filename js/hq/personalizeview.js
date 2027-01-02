/* ──────────────────────────────────────────────────────────────────────────
   Personalize (#/personalize): how Ash HQ looks, moves and reads, in one
   place. It reuses the settings that already exist (theme, the day's end,
   the week's start, working hours, departments, calendar hours, briefing
   departments) and adds the motion level, the clock, the default calendar
   views and when the briefing turns into the evening review.

   Theme and motion are saved on this device (a phone can stay calmer than a
   desktop); everything else is saved to your settings, so every device
   starts the same way.
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, header, setClockSource, timeText, WD } from "./kit.js";
import { OUTBOX_PREF, unsent, clearUnsent } from "./outbox.js";
import { R, H, saveHQ } from "./registry.js";
import { hqOf, DEFAULT_HQ } from "./records.js";
import { DEPARTMENTS } from "./depts.js";
import { layoutOf } from "./overview.js";
import { ring } from "./widgets.js";
import { THEMES, themePref } from "../theme.js";
import { motionLevel, setMotion } from "../motion.js";
import { hydrationOf } from "../hydration.js";
import { MODES as SPEAK_MODES, speechPrefs, setSpeechPrefs, canSpeak, voices, speak, stopSpeaking } from "./speech.js";

// every timeText() in Ash HQ follows the clock chosen here
setClockSource(() => hqOf(H.state?.()).display?.clock);

const reducedByDevice = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const MOTION = [["full", "Full", "Numbers count, meters sweep, water rises, milestones celebrate."], ["subtle", "Subtle", "Changes still glide, but nothing counts up on arrival and nothing glows."], ["off", "Off", "Everything changes at once."]];
/** The little preview: a ring and a number that move the way the setting says. */
const demo = { v: 0.42 };

const seg = (label, opts, cur, act, extra = "") => `<div class="seg" role="radiogroup" aria-label="${esc(label)}">${opts.map(([v, l]) => `<button type="button" role="radio" aria-checked="${String(v) === String(cur)}" aria-pressed="${String(v) === String(cur)}" data-act="${act}" data-v="${esc(String(v))}"${extra}>${esc(l)}</button>`).join("")}</div>`;
const prefSeg = (label, k, opts, cur) => `<div class="seg" role="radiogroup" aria-label="${esc(label)}">${opts.map(([v, l]) => `<button type="button" role="radio" aria-checked="${v === cur}" aria-pressed="${v === cur}" data-act="set-pref" data-k="${k}" data-v="${v}">${esc(l)}</button>`).join("")}</div>`;
const row = (title, sub, control) => `<div class="ps-row"><div class="ps-l"><b>${esc(title)}</b>${sub ? `<span>${sub}</span>` : ""}</div><div class="ps-c">${control}</div></div>`;
const card = (id, ico, title, sub, body) => `<section class="card ps-card" id="ps-${id}"><div class="cardhead"><h2 data-ico="${ico}">${esc(title)}</h2></div>${sub ? `<p class="hint small ps-sub">${sub}</p>` : ""}${body}</section>`;

/** Change one setting by path ("calendar.view.phone") and save. */
function setHQ(path, value) {
  const hq = structuredClone(hqOf(H.state()));
  const keys = path.split(".");
  let o = hq;
  for (const k of keys.slice(0, -1)) o = o[k] ??= {};
  o[keys.at(-1)] = value;
  saveHQ(hq);
}

R.pages.personalize = {
  title: "Personalize",
  render: (ctx) => {
    const st = ctx.state, hq = hqOf(st), p = st.prefs || {};
    const mot = motionLevel();
    const look = card("look", "sun", "Look and feel", "Saved on this device, so a phone can be calmer than a desktop.", `
      ${row("Theme", "System follows this device's light or dark setting.", seg("Theme", THEMES, themePref(), "theme-set"))}
      ${row("Motion", esc(MOTION.find(([v]) => v === mot)?.[2] || ""), seg("Motion", MOTION.map(([v, l]) => [v, l]), mot, "ps-motion"))}
      ${reducedByDevice() ? `<p class="ps-note">${icon("alert")}<span>This device asks for reduced motion, so movement stays off whatever is chosen here.</span></p>` : ""}
      <div class="ps-demo" id="ps-demo">
        ${ring(demo.v, { size: 56, stroke: 6, color: "var(--water)", label: "Preview ring" })}
        <div class="ps-dv"><b data-count>${Math.round(demo.v * 2400).toLocaleString("en-US")}</b><span>ml of 2,400 (a preview, not your data)</span><span class="ps-dbar"><i data-fill style="width:${(demo.v * 100).toFixed(1)}%"></i></span></div>
        <button type="button" class="btn sm" data-act="ps-demo">Try it</button>
      </div>`);
    const day = card("day", "clock", "Your day and week", "Saved to your settings: every device uses them.", `
      ${row("Your day ends at", "Tracking keeps counting toward the day you were living until then, so a late snack or after-midnight steps belong to the right day.", prefSeg("Day ends", "dayStart", [[0, "Midnight"], [2, "2 AM"], [3, "3 AM"], [4, "4 AM"], [5, "5 AM"]], p.dayStart ?? 3))}
      ${row("Your week starts on", "Weekly totals, reviews, the calendar and weekly goals follow it.", prefSeg("Week starts", "weekStart", [[1, "Monday"], [0, "Sunday"]], p.weekStart ?? 1))}
      ${row("Clock", `Times across Ash HQ read like ${esc(timeText("14:30"))}.`, seg("Clock", [["12", "12-hour"], ["24", "24-hour"]], hq.display?.clock || "12", "ps-set", ` data-k="display.clock"`))}
      ${row("Working days", "Used for focus planning, availability and the work-week calendar.", `<div class="ps-days" role="group" aria-label="Working days">${[1, 2, 3, 4, 5, 6, 0].map((d) => `<button type="button" class="ps-day${hq.time.workDays.includes(d) ? " on" : ""}" data-act="ps-workday" data-v="${d}" aria-pressed="${hq.time.workDays.includes(d)}">${WD[d].slice(0, 2)}</button>`).join("")}</div>`)}
      <form class="ps-row" data-form="ps-hours"><div class="ps-l"><b>Working hours</b><span>When the planning assistant looks for focus time.</span></div>
        <div class="ps-c ps-hours"><input type="time" name="s" value="${esc(hq.time.workStart)}" aria-label="Work starts" required><span>to</span><input type="time" name="e" value="${esc(hq.time.workEnd)}" aria-label="Work ends" required><button type="submit" class="btn sm">Save</button></div></form>`);
    const cc = card("cc", "layout", "Command center", "Desktop and phone keep separate layouts. Arrange widgets on the overview itself.", `
      ${row("Desktop layout", `${layoutOf(hq, false).length} widgets${hq.overview.layouts?.desktop ? "" : " (recommended)"}`, "")}
      ${row("Phone layout", `${layoutOf(hq, true).length} widgets${hq.overview.layouts?.mobile ? "" : " (recommended)"}`, "")}
      <div class="ps-acts"><button type="button" class="btn primary" data-act="ps-arrange">${icon("layout")}<span>Arrange widgets</span></button><button type="button" class="btn ghost" data-act="ps-reset-layouts">Reset both to recommended</button></div>`);
    const depts = card("depts", "grid", "Departments", "Switch off what you don't use: it leaves the navigation, overview, briefings, search and notifications. Nothing is deleted.", `
      ${DEPARTMENTS.filter((d) => d.id !== "overview" && d.id !== "health").map((d) => row(d.name, esc(d.blurb || ""), `<button type="button" class="switch${hq.departments[d.id] !== false ? " on" : ""}" role="switch" aria-checked="${hq.departments[d.id] !== false}" aria-label="${esc(d.name)}" data-act="ps-dept" data-v="${d.id}"><i></i></button>`)).join("")}`);
    const views = [["day", "Day"], ["week", "Week"], ["month", "Month"], ["agenda", "Agenda"]];
    const cal = card("cal", "calendar", "Calendar", "", `
      ${row("Opens on, desktop", "", seg("Desktop view", views, hq.calendar.view?.desktop || "week", "ps-set", ` data-k="calendar.view.desktop"`))}
      ${row("Opens on, phone", "", seg("Phone view", views, hq.calendar.view?.phone || "agenda", "ps-set", ` data-k="calendar.view.phone"`))}
      ${row("Week view", "Show only your working days.", seg("Week view", [["false", "Every day"], ["true", "Working days"]], String(hq.calendar.workweek), "ps-set", ` data-k="calendar.workweek" data-bool`))}
      ${row("Hours shown", "The day and week grid starts and ends here.", `<div class="ps-hours"><select data-ps-sel="calendar.from" aria-label="From">${Array.from({ length: 21 }, (_, h) => `<option value="${h}"${hq.calendar.from === h ? " selected" : ""}>${esc(timeText(`${String(h).padStart(2, "0")}:00`))}</option>`).join("")}</select><span>to</span><select data-ps-sel="calendar.to" aria-label="To">${Array.from({ length: 21 }, (_, i) => i + 4).map((h) => `<option value="${h}"${hq.calendar.to === h ? " selected" : ""}>${h === 24 ? "Midnight" : esc(timeText(`${String(h).padStart(2, "0")}:00`))}</option>`).join("")}</select></div>`)}`);
    const off = hq.briefing?.depts || {};
    const brief = card("brief", "brief", "Briefings", "The briefing reads only what's recorded; a department you leave out isn't mentioned.", `
      ${row("Evening review from", "Before this the briefing looks ahead; after it, back over the day.", seg("Evening from", [16, 17, 18, 19, 20].map((h) => [h, timeText(`${h}:00`)]), hq.briefing?.evening ?? 16, "ps-evening"))}
      ${row("In the briefing", "", `<div class="ps-chips">${[["time", "Schedule & tasks"], ["health", "Health"], ["wealth", "Money"], ["goals", "Habits & goals"]].map(([id, l]) => `<button type="button" class="srcchip${off[id] === false ? "" : " on"}" data-act="ps-brief" data-v="${id}" aria-pressed="${off[id] !== false}"${hq.departments[id] === false ? ` disabled title="This department is switched off"` : ""}>${esc(l)}</button>`).join("")}</div>`)}`);
    const unit = hydrationOf(ctx.g || {}).unit === "oz" ? "fl oz" : "ml";
    const more = card("more", "sliders", "Units, targets and alerts", "These live with the things they measure.", `
      ${row("Water unit", `Now ${esc(unit)}. Change it, and the daily target, under Settings → Goals.`, `<a class="btn sm" href="#/settings">Settings</a>`)}
      ${row("Currency", `Now ${esc(hq.wealth.currency)}. Set in Wealth settings.`, `<a class="btn sm" href="#/settings">Settings</a>`)}
      ${row("Notifications", "What reaches your phone, quiet hours and the daily digest.", `<a class="btn sm" href="#/notifications">Notifications</a>`)}`);
    return `${header(ctx, { title: "Personalize", sub: "How Ash HQ looks, moves and reads. Nothing here changes your records.", actions: `<a class="btn ghost" href="#/dashboards">${icon("layout")}<span>Dashboards</span></a><a class="btn ghost" href="#/fields">${icon("sliders")}<span>Your fields</span></a>` })}
      <div class="ps-grid">${look}${day}${cc}${cal}${brief}${depts}${more}${(R.psCards || []).map((f) => f(hq)).join("")}${voiceCard()}${offlineCard()}</div>`;
  },
  mount: (view, ctx) => {
    for (const s of view.querySelectorAll("[data-ps-sel]")) s.addEventListener("change", () => setHQ(s.dataset.psSel, Number(s.value)));
    // #/personalize?s=weather opens at that card (once per visit)
    const sec = ctx?.params?.s;
    if (sec && /^[a-z]+$/.test(sec) && view.dataset.psAt !== sec) { view.dataset.psAt = sec; view.querySelector(`#ps-${sec}`)?.scrollIntoView({ block: "start" }); }
  },
};

/* Sprint 12: spoken replies (hq/speech.js), saved on this device: a phone in your pocket and a desktop can differ */
function voiceCard() {
  if (!canSpeak()) return card("voice", "mic", "Spoken replies", "", `<p class="ps-note">${icon("info")}<span>This browser can't read aloud. Ask Ash's answers stay as text, and you can still ask by voice where the browser allows it.</span></p>`);
  const p = speechPrefs(), list = voices();
  const opt = (v) => `<option value="${esc(v.uri)}"${v.uri === p.voice ? " selected" : ""}${!v.local && !p.online ? " disabled" : ""}>${esc(v.name)} (${esc(v.lang)}${v.local ? "" : ", online"})</option>`;
  const local = list.filter((v) => v.local), online = list.filter((v) => !v.local);
  return card("voice", "mic", "Spoken replies", "Saved on this device. Answers are always shown as text too; nothing is recorded or kept.", `
    ${row("Read Ask Ash's answers aloud", "Each answer also has its own Listen button.", seg("Read answers aloud", SPEAK_MODES, p.mode, "ps-speak-mode"))}
    ${row("Voice", list.length ? "Voices on this device are used unless you allow online ones." : "This device hasn't listed its voices yet. Reopen this page in a moment.", list.length ? `<select class="ps-voice" data-act-change="ps-speak-voice" aria-label="Voice"><option value="">Device default for your language</option>${local.length ? `<optgroup label="On this device">${local.map(opt).join("")}</optgroup>` : ""}${online.length ? `<optgroup label="Online (the text goes to the browser maker's speech service)">${online.map(opt).join("")}</optgroup>` : ""}</select>` : "")}
    ${row("Speed", "", seg("Speed", [[0.8, "Slower"], [1, "Normal"], [1.2, "Faster"], [1.4, "Fastest"]], p.rate, "ps-speak-rate"))}
    ${online.length ? `<label class="ps-check"><input type="checkbox" data-act-change="ps-speak-online"${p.online ? " checked" : ""}> <span><b>Allow online voices</b><em>Some browsers offer extra voices that run on the browser maker's servers. With this on, the answer's text is sent there to be spoken. Off, only voices on this device are used.</em></span></label>` : ""}
    <div class="ps-acts"><button type="button" class="btn sm" data-act="ps-speak-try">${icon("play")}<span>Try it</span></button><button type="button" class="btn sm ghost" data-act="ps-speak-stop">${icon("stop")}<span>Stop</span></button></div>`);
}
R.acts["ps-speak-mode"] = (el) => { setSpeechPrefs({ mode: el.dataset.v }); H.render(); return false; };
R.acts["ps-speak-rate"] = (el) => { setSpeechPrefs({ rate: Number(el.dataset.v) }); H.render(); return false; };
R.acts["ps-speak-voice"] = (el) => { setSpeechPrefs({ voice: el.value }); return false; };
R.acts["ps-speak-online"] = (el) => { setSpeechPrefs({ online: el.checked }); if (!el.checked) stopSpeaking(); return true; };
R.acts["ps-speak-try"] = () => { if (!speak("This is how Ash reads an answer. Three tasks are due today, and nothing is overdue.", "try")) H.toast("No voice on this device is available. Allow online voices, or keep reading the text."); return false; };
R.acts["ps-speak-stop"] = () => { stopSpeaking(); return false; };
// the voice list can arrive after the page has drawn
if (typeof window !== "undefined" && canSpeak()) window.speechSynthesis.addEventListener?.("voiceschanged", () => { if (H.ctx?.().page === "personalize") H.render(); });

/* Sprint 11 §28: unsent changes kept on this device (hq/outbox.js) */
function offlineCard() {
  let keep = true, n = 0;
  try { keep = localStorage.getItem(OUTBOX_PREF) !== "0"; n = unsent(localStorage).length; } catch { /* storage blocked */ }
  return `<section class="card ps-card"><div class="cardhead"><h2 data-ico="cloud">Offline on this device</h2></div>
    <label class="ps-check"><input type="checkbox" data-act-change="ps-outbox"${keep ? " checked" : ""}> <span><b>Keep unsent changes on this device</b><em>If you're offline, what you save waits here until it can be sent, even if you close the app: up to 7 days, cleared when you sign out. Private groups (journal, money, people, trips, documents, medical) only if you allow them on this browser in Privacy &amp; security; otherwise they wait only while the app stays open. A record changed elsewhere meanwhile is never overwritten: your edit goes to the Action Center instead.</em></span></label>
    <p class="hint small">${n ? `${n} change${n === 1 ? "" : "s"} waiting on this device. <button type="button" class="linkbtn danger" data-act="ps-outbox-clear">Discard them</button>` : "Nothing waiting on this device."}</p></section>`;
}
// Sprint 12: turning it off moves what's stored back into this tab's memory (said so), never silently dropping it
R.acts["ps-outbox"] = (el) => { try { localStorage.setItem(OUTBOX_PREF, el.checked ? "1" : "0"); } catch {} if (!el.checked) H.enforceLocalPrivacy?.(); H.toast(el.checked ? "Unsent changes will be kept on this device" : "Unsent changes will wait only while the app is open"); return true; };
// discarding also stops this tab (and other tabs) from sending them from memory
R.acts["ps-outbox-clear"] = () => { if (!confirm("Discard the changes waiting on this device? They haven't reached the server and can't be recovered.")) return false; const n = H.discardAllUnsent ? H.discardAllUnsent() : (clearUnsent(localStorage), 0); H.toast(n ? `Discarded ${n} unsent change${n === 1 ? "" : "s"}` : "Discarded"); return true; };

R.acts["ps-motion"] = (el) => { setMotion(el.dataset.v); H.render(); return false; };
R.acts["ps-demo"] = () => { demo.v = demo.v > 0.6 ? 0.42 : 0.86; H.render(); return false; };
R.acts["ps-set"] = (el) => { setHQ(el.dataset.k, "bool" in el.dataset ? el.dataset.v === "true" : el.dataset.v); return false; };
R.acts["ps-evening"] = (el) => { setHQ("briefing.evening", Number(el.dataset.v)); return false; };
R.acts["ps-workday"] = (el) => {
  const d = Number(el.dataset.v), cur = hqOf(H.state()).time.workDays;
  const next = cur.includes(d) ? cur.filter((x) => x !== d) : [...cur, d].sort();
  setHQ("time.workDays", next);
  return false;
};
R.forms["ps-hours"] = (f) => {
  const s = f.elements.s.value, e = f.elements.e.value;
  if (!s || !e || e <= s) { H.toast("Work has to end after it starts"); return; }
  const hq = hqOf(H.state());
  saveHQ({ ...hq, time: { ...hq.time, workStart: s, workEnd: e } });
  H.toast("Working hours saved");
};
R.acts["ps-dept"] = (el) => { const hq = hqOf(H.state()); setHQ(`departments.${el.dataset.v}`, hq.departments[el.dataset.v] === false); return false; };
R.acts["ps-brief"] = (el) => {
  const hq = structuredClone(hqOf(H.state()));
  const depts = { ...(hq.briefing?.depts || {}) };
  if (depts[el.dataset.v] === false) delete depts[el.dataset.v]; else depts[el.dataset.v] = false;
  hq.briefing = { ...(hq.briefing || DEFAULT_HQ.briefing), depts };
  saveHQ(hq);
  return false;
};
R.acts["ps-arrange"] = () => { H.ui.ovEdit = true; location.hash = "#/overview"; return false; };
R.acts["ps-reset-layouts"] = () => {
  if (!confirm("Put the recommended widgets back on both the desktop and the phone layout?")) return false;
  setHQ("overview.layouts", { desktop: null, mobile: null });
  H.toast("Both layouts are back to the recommended ones");
  return false;
};
