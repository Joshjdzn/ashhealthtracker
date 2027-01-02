/* ──────────────────────────────────────────────────────────────────────────
   Mind → Dashboard (with the meditation timer), Journal, Learning, Decisions.
   Reading keeps its own page (js/readingview.js) and sits in this department.

   The journal is private: never scored, never summarised, never sent to an
   AI service, and left out of the off-site backup link unless you allow it
   (Settings → Privacy & data). It saves as you write.
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, header, section, empty, chip, bar, dur, plural, relDays, shortDate, timeText, WD, WD_LONG, MO, MO_LONG } from "./kit.js";
import { R, H, list, byId, saveRecord, isDemo } from "./registry.js";
import { hqOf } from "./records.js";
import { journalOn, journalDays, searchJournal, mindfulTotals, dueForReview, reviewed, decisionsToReview, miniMarkdown, journalTags } from "./mind.js";
import { addDays, parseKey, isKey, daysBetween, nowKey } from "./recur.js";
import { readingDay } from "../reading.js";
import { saveHQ } from "./overview.js";
import { studyChart } from "./knowledgeview.js";

const weekStart = (k) => addDays(k, -((weekdayOfKey(k) + 6) % 7));
const weekdayOfKey = (k) => parseKey(k).getDay();
const hhmmNow = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
const MODES = { free: "Free writing", morning: "Morning reflection", evening: "Evening reflection", template: "From a template" };

/* ── Dashboard ─────────────────────────────────────────────────────────── */

R.pages.mind = {
  title: "Mind",
  render: (ctx) => {
    const st = ctx.state, hq = hqOf(st), k = ctx.today;
    const r = readingDay(ctx.days[k], ctx.g, k);
    const a = weekStart(k);
    const mt = mindfulTotals(list(st, "mindful"), a, k);
    const mToday = mindfulTotals(list(st, "mindful"), k, k);
    const jToday = journalOn(list(st, "journal"), k);
    const jDays = journalDays(list(st, "journal"), k, 30);
    const due = dueForReview(list(st, "note"), k);
    const topics = list(st, "topic").filter((t) => t.status === "active");
    const decisions = decisionsToReview(list(st, "decision"), k);
    const hour = new Date().getHours();
    const mode = hour < 12 ? "morning" : hour >= 17 ? "evening" : null;
    const prompts = mode ? hq.mind.prompts[mode] : [];
    const doneMode = mode && jToday.some((j) => j.mode === mode);
    const goal = hq.mind.meditationGoalMin;
    return `${header(ctx, { title: "Mind", actions: `<a class="btn" href="#/journal?new=${mode || "free"}">${icon("journal")}<span>Write</span></a><button type="button" class="btn primary" data-act="med-open">${icon("lotus")}<span>Meditate</span></button>` })}
    <section class="mind-strip">
      <a class="mcell" href="#/reading" data-d="mind"><span class="mc-h">${icon("book")}Reading today</span><b class="mc-v">${r.min || 0}<small>/${r.target} min</small></b>${bar(r.target ? Math.min(1, (r.min || 0) / r.target) : null, "Reading today")}</a>
      <button type="button" class="mcell" data-act="med-open" data-d="mind"><span class="mc-h">${icon("lotus")}Mindfulness</span><b class="mc-v">${mt.minutes ? dur(mt.minutes) : "—"}</b><span class="mc-s">${mt.n ? `this week · ${plural(mt.days, "day")}` : "none this week"}${goal ? ` · goal ${dur(goal)}` : ""}</span></button>
      <a class="mcell" href="#/journal" data-d="mind"><span class="mc-h">${icon("journal")}Journal</span><b class="mc-v">${jToday.length ? "Written" : "Not yet"}</b><span class="mc-s">today · ${plural(jDays, "day")} with an entry in 30</span></a>
      <a class="mcell" href="#/learning" data-d="mind"><span class="mc-h">${icon("bulb")}To review</span><b class="mc-v">${due.length}</b><span class="mc-s">${due.length ? "notes ready, a few minutes" : "nothing due"}</span></a>
    </section>
    <div class="hq-cols">
      <div class="col">
        ${mode ? section(mode === "morning" ? "Morning reflection" : "Evening reflection", doneMode
          ? `<div class="att-clear">${icon("check")}<div><b>Done for this ${mode}.</b><span>Read it back or add to it in your journal.</span></div></div>`
          : `<ul class="prompts">${prompts.map((p) => `<li>${esc(p)}</li>`).join("")}</ul><a class="btn primary" href="#/journal?new=${mode}">Start writing</a><p class="hint small">Private: never scored, never sent anywhere. Change these questions on the Journal page.</p>`, { ico: mode === "morning" ? "sun" : "moon" }) : ""}
        ${meditateCard(ctx)}
        ${decisions.length ? section("Decisions to review", `<ul class="hq-list">${decisions.map((d) => `<li><button type="button" class="hq-row" data-act="hq-edit" data-kind="decision" data-id="${esc(d.id)}"><span class="rt"><b>${esc(d.title)}</b><span>Review date ${relDays(d.reviewOn, k)}${d.chosen ? ` · chose ${esc(d.chosen)}` : ""}</span></span>${icon("chevron")}</button></li>`).join("")}</ul>`, { ico: "decision", action: `<a class="linkbtn" href="#/decisions">All decisions</a>` }) : ""}
      </div>
      <div class="col">
        ${section("Learning", topics.length ? `<ul class="topics">${topics.map((t) => `<li><a href="#/learning?t=${esc(t.id)}"><b>${esc(t.name)}</b><span>${esc(t.kind)}${t.progress != null ? ` · ${t.progress}%` : ""} · ${plural(list(st, "note").filter((n) => n.topicId === t.id).length, "note")}</span></a>${t.progress != null ? bar(t.progress / 100, `${t.name}: ${t.progress}%`) : ""}</li>`).join("")}</ul>`
          : empty({ ico: "bulb", title: "Nothing you're learning yet", text: "Add a topic, course, skill or project, and keep notes against it.", action: `<button type="button" class="btn" data-act="hq-new" data-kind="topic">${icon("plus")}<span>Add a topic</span></button>` }), { ico: "bulb", action: `<a class="linkbtn" href="#/learning">Learning</a>` })}
        ${section("Mindfulness log", mindLog(ctx), { ico: "lotus", action: `<button type="button" class="linkbtn" data-act="hq-new" data-kind="mindful" data-preset='${esc(JSON.stringify({ date: k, at: hhmmNow(), kind: "meditation" }))}'>Add by hand</button>` })}
      </div>
    </div>`;
  },
};

function mindLog(ctx) {
  const s = list(ctx.state, "mindful").sort((a, b) => (b.date + (b.at || "")).localeCompare(a.date + (a.at || ""))).slice(0, 6);
  if (!s.length) return `<p class="hint">Sessions from the timer, or added by hand, show here.</p>`;
  return `<ul class="hq-list">${s.map((m) => `<li><button type="button" class="hq-row" data-act="hq-edit" data-kind="mindful" data-id="${esc(m.id)}"><span class="rt"><b>${dur(m.minutes)} ${esc(m.kind || "meditation")}</b><span>${relDays(m.date, ctx.today)}${m.at ? ` · ${timeText(m.at)}` : ""}${m.note ? ` · ${esc(m.note)}` : ""}</span></span></button></li>`).join("")}</ul>`;
}

/* ── the meditation timer ──────────────────────────────────────────────── */

const PRESETS = [3, 5, 10, 15, 20, 30];
let med = null; // { total (s) | null, startedAt, acc (ms), running, done, chime, logged }
let medTick = null;
let audio = null;

function meditateCard() {
  if (med && !med.done) return section("Meditate", `<p>A session is ${med.running ? "running" : "paused"}: ${fmt(medElapsed() / 1000)} so far.</p><div class="med-pick"><button type="button" class="btn primary" data-act="med-open">Back to it</button></div>`, { ico: "lotus" });
  return section("Meditate", `<div class="med-pick">${PRESETS.map((m) => `<button type="button" class="catchip" data-act="med-open" data-min="${m}">${m} min</button>`).join("")}<button type="button" class="catchip" data-act="med-open" data-min="0">Open-ended</button></div>
    <p class="hint small">A quiet timer. Finished sessions go in your mindfulness log; stopping early keeps what you did.</p>`, { ico: "lotus" });
}

/* A session survives a refresh or a closed tab: it's kept in this browser (a timer, nothing private) until finished or discarded. */
const MED_KEY = "ash-med-timer";
function keepMed() {
  try { if (med && !med.done) localStorage.setItem(MED_KEY, JSON.stringify({ ...med, chime: !!med.chime })); else localStorage.removeItem(MED_KEY); } catch { /* this browser only */ }
}
try {
  const m = JSON.parse(localStorage.getItem(MED_KEY) || "null");
  if (m && !m.done && typeof m.startedAt === "number" && typeof m.acc === "number") { med = { ...m, logged: false }; setTimeout(() => { if (med?.running) medLoop(); }, 1500); }
} catch { /* nothing kept */ }

const medElapsed = () => (med ? med.acc + (med.running ? Date.now() - med.startedAt : 0) : 0);
const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

R.panels.meditate = () => {
  if (!med) {
    return `<div class="qk med"><header><div><div class="eyebrow">Mind</div><h2>Meditate</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
      <div class="med-pick big">${PRESETS.map((m) => `<button type="button" class="catchip" data-act="med-start" data-min="${m}">${m} min</button>`).join("")}<button type="button" class="catchip" data-act="med-start" data-min="0">Open-ended</button></div>
      <form class="med-custom" data-form="med-custom"><span class="inp unit"><input type="number" name="min" min="1" max="180" step="1" placeholder="Any length" aria-label="Minutes"><em>min</em></span><button type="submit" class="btn sm">Start</button></form>
      <label class="chk"><input type="checkbox" data-med-chime checked><i></i>A soft tone at the end</label></div>`;
  }
  const el = medElapsed() / 1000;
  const left = med.total ? Math.max(0, med.total - el) : null;
  const frac = med.total ? Math.min(1, el / med.total) : 0;
  const C = 2 * Math.PI * 92;
  return `<div class="qk med">
    <header><div><div class="eyebrow">Mind</div><h2>${med.done ? "Done" : med.total ? `${Math.round(med.total / 60)} minutes` : "Open-ended"}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <div class="med-ring${med.running ? " on" : ""}">
      <svg viewBox="0 0 200 200" aria-hidden="true"><circle cx="100" cy="100" r="92" class="tr"/><circle cx="100" cy="100" r="92" class="ar" data-med-arc stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - frac)}" transform="rotate(-90 100 100)"/></svg>
      <div class="med-c"><b data-med-time>${med.done ? fmt(el) : fmt(left ?? el)}</b><span>${med.done ? (med.logged ? "logged" : "not logged") : med.total ? "remaining" : "so far"}</span></div>
    </div>
    <div class="med-acts">${med.done
      ? `<button type="button" class="btn primary" data-close>Close</button>`
      : `${med.running ? `<button type="button" class="btn" data-act="med-pause">${icon("pause")}<span>Pause</span></button>` : `<button type="button" class="btn" data-act="med-resume">${icon("play")}<span>Resume</span></button>`}<button type="button" class="btn primary" data-act="med-finish">${icon("check")}<span>Finish</span></button><button type="button" class="btn ghost" data-act="med-cancel">Discard</button>`}</div>
  </div>`;
};

function chime() {
  if (!audio || !med?.chime) return;
  try {
    const t = audio.currentTime;
    for (const [f, d] of [[528, 0], [792, 0.02]]) {
      const o = audio.createOscillator(), g = audio.createGain();
      o.type = "sine"; o.frequency.value = f;
      g.gain.setValueAtTime(0, t + d); g.gain.linearRampToValueAtTime(0.18, t + d + 0.04); g.gain.exponentialRampToValueAtTime(0.0001, t + d + 4);
      o.connect(g).connect(audio.destination); o.start(t + d); o.stop(t + d + 4.2);
    }
  } catch { /* no sound: fine */ }
}

function medLoop() {
  clearInterval(medTick);
  medTick = setInterval(() => {
    if (!med || med.done) { clearInterval(medTick); return; }
    if (!H?.state()?.hq) return; // the page is still loading: a session restored after a refresh waits for it
    const el = medElapsed() / 1000;
    if (med.total && el >= med.total) { finish(true); return; }
    const t = document.querySelector("[data-med-time]");
    if (t) t.textContent = fmt(med.total ? med.total - el : el);
    const arc = document.querySelector("[data-med-arc]");
    if (arc && med.total) { const C = 2 * Math.PI * 92; arc.setAttribute("stroke-dashoffset", String(C * (1 - el / med.total))); }
  }, 250);
}

function finish(complete) {
  if (!med || med.done) return;
  const sec = Math.min(medElapsed() / 1000, med.total || Infinity);
  med.acc = sec * 1000; med.running = false; med.done = true;
  clearInterval(medTick);
  keepMed();
  if (complete) chime();
  const minutes = Math.round((sec / 60) * 10) / 10;
  if (minutes >= 0.5) {
    saveRecord("mindful", { date: nowKey(), at: hhmmNow(), minutes, kind: "meditation" }, { silent: true });
    med.logged = true;
    H.toast(`${dur(minutes)} of meditation logged`);
  } else H.toast("Under half a minute: not logged");
  H.refreshPanel();
}

R.acts["med-open"] = (el) => {
  if (med && !med.done) { H.openPanel({ kind: "meditate" }); return false; }
  med = null;
  if (el.dataset.min != null) { startMed(Number(el.dataset.min), true); return false; }
  H.openPanel({ kind: "meditate" });
  return false;
};
function startMed(min, chimeOn) {
  try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); audio.resume?.(); } catch { audio = null; }
  med = { total: min > 0 ? min * 60 : null, startedAt: Date.now(), acc: 0, running: true, done: false, chime: chimeOn, logged: false };
  keepMed();
  H.openPanel({ kind: "meditate" });
  medLoop();
}
R.forms["med-custom"] = (f) => {
  const m = Math.round(Number(f.elements.min.value));
  if (!(m >= 1 && m <= 180)) { H.toast("Between 1 and 180 minutes"); return; }
  startMed(m, !!document.querySelector("[data-med-chime]")?.checked);
};
R.acts["med-start"] = (el) => { startMed(Number(el.dataset.min), !!document.querySelector("[data-med-chime]")?.checked); return false; };
R.acts["med-pause"] = () => { if (med?.running) { med.acc = medElapsed(); med.running = false; keepMed(); H.refreshPanel(); } return false; };
R.acts["med-resume"] = () => { if (med && !med.running && !med.done) { med.startedAt = Date.now(); med.running = true; keepMed(); H.refreshPanel(); medLoop(); } return false; };
R.acts["med-finish"] = () => { finish(med?.total ? medElapsed() / 1000 >= med.total : false); return false; };
R.acts["med-cancel"] = () => {
  if (med && medElapsed() > 60000 && !confirm("Discard this session without logging it?")) return false;
  clearInterval(medTick); med = null; keepMed(); H.closePanel();
  return false;
};

/* ── Journal ───────────────────────────────────────────────────────────── */

let jPending = null; // a save waiting for a pause in typing
let jStatusTimer = null;

function flushJournal() {
  if (!jPending) return;
  const fn = jPending; jPending = null;
  fn();
}

function readEditor(f) {
  const id = f.dataset.id;
  const prev = (id && byId(H.state(), "journal", id)) || {};
  const mode = f.dataset.mode;
  const out = { ...prev, date: f.elements.date.value || nowKey(), mode, draft: false };
  if (mode === "template") out.template = f.dataset.template || prev.template;
  if (mode === "free") { out.title = f.elements.title.value; out.body = f.elements.body.value; }
  else out.answers = [...f.querySelectorAll("[data-prompt]")].map((t) => ({ prompt: t.dataset.prompt, answer: t.value })).filter((a) => a.answer.trim() || prev.answers?.some((p) => p.prompt === a.prompt));
  const extra = f.elements.extra?.value;
  if (mode !== "free") out.body = extra;
  out.tags = f.elements.tags.value;
  out.mood = f.elements.mood.value;
  return out;
}

const hasWords = (e) => (e.title || "").trim() || (e.body || "").trim() || (e.answers || []).some((a) => (a.answer || "").trim());

function saveEditor(f, { quiet = true } = {}) {
  const raw = readEditor(f);
  if (!hasWords(raw) && !f.dataset.id) return null; // nothing written yet: nothing to keep
  // the status line only says "Saved" once the server has confirmed it
  const status = (text, ok) => { const s = document.querySelector("[data-jstatus]"); if (s) { s.textContent = text; s.classList.toggle("ok", ok); s.classList.toggle("bad", !ok); } };
  const rec = saveRecord("journal", raw, {
    silent: true, quiet,
    onSaved: (r) => status(r === "saved" ? `Saved ${timeText(hhmmNow())}` : r === "sample" ? "Kept on this page (sample data isn't saved)" : r === "queued" ? "Offline: saved here, sent when you're back online" : "Not saved: check your connection and keep this page open", r === "saved" || r === "sample"),
  });
  if (rec && !f.dataset.id) {
    f.dataset.id = rec.id;
    history.replaceState(null, "", `#/journal?id=${encodeURIComponent(rec.id)}`);
  }
  return rec;
}

function editor(ctx, entry, mode, tpl) {
  const hq = hqOf(ctx.state);
  const e = entry || { date: isKey(ctx.params?.date) && ctx.params.date <= ctx.today ? ctx.params.date : ctx.today, mode, template: tpl?.name };
  const m = e.mode || mode || "free";
  const tplPrompts = m === "template" ? (tpl?.prompts || hq.mind.templates.find((x) => x.name === e.template)?.prompts || []) : [];
  const prompts = m === "free" ? [] : [...new Set([...(e.answers || []).map((a) => a.prompt), ...(m === "template" ? tplPrompts : hq.mind.promptsOn ? hq.mind.prompts[m] : [])])];
  const ans = (p) => e.answers?.find((a) => a.prompt === p)?.answer || "";
  return `<form class="card jed" data-jform data-id="${esc(e.id || "")}" data-mode="${m}" data-template="${esc(e.template || "")}" autocomplete="off">
    <div class="jed-h">
      <div><div class="eyebrow">${esc(m === "template" ? e.template || "Template" : MODES[m])}</div><input type="date" name="date" value="${esc(e.date)}" max="${ctx.today}" aria-label="Date" class="jdate"></div>
      <span class="jed-r">${m === "free" ? `<button type="button" class="btn sm ghost" data-act="j-preview" aria-pressed="false">Preview</button>` : ""}<span class="jstatus" data-jstatus>${e.id ? "Saved" : "Saves as you write"}</span></span>
    </div>
    ${m === "free"
      ? `<input name="title" class="jtitle" value="${esc(e.title || "")}" placeholder="Title (optional)" maxlength="200" aria-label="Title">
         <textarea name="body" class="jbody" rows="14" placeholder="Write freely. Nobody reads this but you. (# heading, **bold**, *italic*, - list)" aria-label="Entry" data-focus>${esc(e.body || "")}</textarea>
         <div class="jmd" data-jmd hidden></div>`
      : `${prompts.map((p, i) => `<label class="jq"><span>${esc(p)}</span><textarea data-prompt="${esc(p)}" rows="3"${i === 0 ? " data-focus" : ""}>${esc(ans(p))}</textarea></label>`).join("")}
         <label class="jq"><span>Anything else</span><textarea name="extra" rows="3">${esc(e.body || "")}</textarea></label>`}
    <div class="jmeta"><label class="field"><span>Tags</span><span class="inp"><input name="tags" value="${esc((e.tags || []).join(", "))}" placeholder="comma, separated"></span></label>
      <label class="field"><span>A word for the day (optional)</span><span class="inp"><input name="mood" value="${esc(e.mood || "")}" maxlength="40" placeholder="e.g. steady"></span></label></div>
    <div class="formfoot">${e.id ? `<button type="button" class="btn danger ghost" data-act="hq-del" data-kind="journal" data-id="${esc(e.id)}">Delete entry</button>` : `<span></span>`}<button type="button" class="btn primary" data-act="journal-done">Done</button></div>
  </form>`;
}

R.pages.journal = {
  title: "Journal",
  render: (ctx) => {
    flushJournal();
    const st = ctx.state, hq = hqOf(st);
    const all = list(st, "journal").sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || "").localeCompare(a.createdAt || ""));
    const q = ctx.params?.q || "";
    const tag = ctx.params?.tag || "";
    const found = (q ? searchJournal(all, q) : all).filter((j) => !tag || (j.tags || []).includes(tag));
    const open = ctx.params?.id ? byId(st, "journal", ctx.params.id) : null;
    const tplNew = String(ctx.params?.new || "").startsWith("t:") ? hq.mind.templates.find((x) => x.id === ctx.params.new.slice(2)) : null;
    const newMode = tplNew ? "template" : MODES[ctx.params?.new] && ctx.params.new !== "template" ? ctx.params.new : null;
    const jm = /^\d{4}-\d{2}$/.test(ctx.params?.jm || "") ? ctx.params.jm : (open?.date || ctx.today).slice(0, 7);
    const offsite = !!hq.privacy.offsite.journal;
    const groups = new Map();
    for (const j of found) { const m = j.date.slice(0, 7); if (!groups.has(m)) groups.set(m, []); groups.get(m).push(j); }
    const preview = (j) => esc((j.title || j.body || j.answers?.find((a) => a.answer)?.answer || "").slice(0, 110));
    return `${header(ctx, { title: "Journal", sub: `${icon("lock")} Private. Never scored, never sent to any AI service, ${offsite ? "and included in the off-site backup link because you allowed it" : "and left out of the off-site backup link"}.`, actions: `<button type="button" class="btn ghost" data-act="journal-export">${icon("upload")}<span>Export</span></button>` })}
    <div class="jgrid">
      <div class="jmain">
        ${open || newMode ? editor(ctx, open, newMode, tplNew) : `<section class="card jstart"><div class="jstart-h" role="heading" aria-level="2">Write</div><div class="jmodes">${Object.entries(MODES).filter(([m]) => m !== "template").map(([m, l]) => `<a class="jmode" href="#/journal?new=${m}">${icon(m === "morning" ? "sun" : m === "evening" ? "moon" : "edit")}<b>${l}</b><span>${m === "free" ? "A blank page" : esc(hq.mind.prompts[m].slice(0, 2).join(" · "))}</span></a>`).join("")}${hq.mind.templates.map((t) => `<a class="jmode" href="#/journal?new=t:${esc(t.id)}">${icon("journal")}<b>${esc(t.name)}</b><span>${esc(t.prompts.slice(0, 2).join(" · "))}</span></a>`).join("")}</div></section>`}
        ${promptsCard(hq)}
        ${templatesCard(hq)}
      </div>
      <div class="jside" role="complementary" aria-label="Find and browse entries">
        <form class="hq-search card" data-form="journal-search" role="search">${icon("search")}<input name="q" value="${esc(q)}" placeholder="Search your journal" aria-label="Search your journal">${q ? `<button type="button" class="linkbtn" data-act="journal-clear">Clear</button>` : ""}</form>
        ${journalCalendar(all, jm, ctx.today, open?.date)}
        ${journalTags(all).length ? `<div class="jtags">${journalTags(all).slice(0, 16).map(([t, n]) => `<button type="button" class="hq-chip${t === tag ? " acc" : ""}" data-act="j-tag" data-t="${esc(t === tag ? "" : t)}">${esc(t)} <em>${n}</em></button>`).join("")}</div>` : ""}
        <section class="card jlist">
          ${found.length ? [...groups].map(([m, js]) => `<h3>${MO_LONG[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}</h3><ul>${js.map((j) => `<li><a class="jl${open?.id === j.id ? " on" : ""}" href="#/journal?id=${esc(j.id)}"><span class="jl-d"><b>${parseKey(j.date).getDate()}</b><em>${WD[parseKey(j.date).getDay()]}</em></span><span class="jl-b"><b>${esc(j.title || MODES[j.mode] || "Entry")}</b><span>${preview(j)}</span></span></a></li>`).join("")}</ul>`).join("")
            : q ? `<p class="hint">Nothing matches “${esc(q)}”.</p>` : `<p class="hint">Your entries appear here, newest first.</p>`}
        </section>
      </div>
    </div>`;
  },
  mount: (view) => {
    const f = view.querySelector("[data-jform]");
    if (!f) return;
    const focus = f.querySelector("[data-focus]");
    if (focus && !f.dataset.id) focus.focus();
    f.addEventListener("input", () => {
      const s = view.querySelector("[data-jstatus]");
      if (s) { s.textContent = "Saving…"; s.classList.remove("ok"); }
      clearTimeout(jStatusTimer);
      jPending = () => saveEditor(f);
      jStatusTimer = setTimeout(flushJournal, 900);
    });
    f.addEventListener("focusout", () => { clearTimeout(jStatusTimer); flushJournal(); });
  },
};
addEventListener("pagehide", () => flushJournal());
addEventListener("hashchange", () => { clearTimeout(jStatusTimer); flushJournal(); }, { capture: true });

/** A month of journal days: a dot where you wrote; a day opens its entry (or a new one for that day). */
function journalCalendar(all, jm, today, openDate) {
  const first = `${jm}-01`;
  const startPad = (parseKey(first).getDay() + 6) % 7;
  const days = new Date(Number(jm.slice(0, 4)), Number(jm.slice(5, 7)), 0).getDate();
  const byDay = {};
  for (const j of all) if (j.date.startsWith(jm)) (byDay[j.date] ||= []).push(j);
  const prev = addDays(first, -1).slice(0, 7), next = addDays(`${jm}-${String(days).padStart(2, "0")}`, 1).slice(0, 7);
  const cells = Array.from({ length: startPad }, () => `<span></span>`).concat(Array.from({ length: days }, (_, i) => {
    const k = `${jm}-${String(i + 1).padStart(2, "0")}`;
    const js = byDay[k];
    const href = js ? `#/journal?id=${encodeURIComponent(js[0].id)}` : k <= today ? `#/journal?new=free&date=${k}` : null;
    return href ? `<a class="jc-d${js ? " has" : ""}${k === today ? " today" : ""}${k === openDate ? " on" : ""}" href="${href}" title="${js ? `${js.length} entr${js.length === 1 ? "y" : "ies"}` : "Write for this day"}">${i + 1}</a>` : `<span class="jc-d fut">${i + 1}</span>`;
  }));
  const n = Object.keys(byDay).length;
  return `<section class="card jcal"><div class="jc-h"><a class="nav" href="#/journal?jm=${prev}" aria-label="Previous month">‹</a><b>${MO_LONG[Number(jm.slice(5)) - 1]} ${jm.slice(0, 4)}</b>${next <= today.slice(0, 7) ? `<a class="nav" href="#/journal?jm=${next}" aria-label="Next month">›</a>` : `<span class="nav off"></span>`}</div>
    <div class="jc-g">${["M", "T", "W", "T", "F", "S", "S"].map((d) => `<em>${d}</em>`).join("")}${cells.join("")}</div>
    <p class="hint small">${n ? `${n} day${n === 1 ? "" : "s"} with an entry` : "No entries this month"}. Just a record, not a streak.</p></section>`;
}
R.acts["j-tag"] = (el) => { H.setRouteParams({ ...(H.ctx().params || {}), tag: el.dataset.t || undefined }); return false; };
R.acts["j-preview"] = (el) => {
  const f = el.closest("[data-jform]");
  const box = f?.querySelector("[data-jmd]"), ta = f?.querySelector("textarea[name=body]");
  if (!box || !ta) return false;
  const on = box.hidden;
  box.innerHTML = on ? miniMarkdown(ta.value) || `<p class="hint">Nothing written yet.</p>` : "";
  box.hidden = !on; ta.hidden = on;
  el.textContent = on ? "Edit" : "Preview";
  el.setAttribute("aria-pressed", String(on));
  return false;
};

/** Your own journal templates, and optional reminders for journal and meditation. */
function templatesCard(hq) {
  const ts = hq.mind.templates;
  return `<details class="card jprompts"><summary>${icon("journal")}<span>Templates and reminders</span></summary>
    <form data-form="journal-templates">
      ${[...ts, { id: "", name: "", prompts: [] }].map((t, i) => `<fieldset class="jtpl"><label class="field"><span>${t.id ? "Template" : "New template"}</span><span class="inp"><input name="n${i}" value="${esc(t.name)}" maxlength="40" placeholder="e.g. Weekly reset"></span></label>
        <label class="field wide"><span>Questions (one per line)</span><span class="inp ta"><textarea name="p${i}" rows="3">${esc(t.prompts.join("\n"))}</textarea></span></label><input type="hidden" name="id${i}" value="${esc(t.id)}"></fieldset>`).join("")}
      <div class="hq-fields"><label class="field"><span>Journal reminder</span><span class="inp"><input type="time" name="rj" value="${esc(hq.mind.reminder.journal)}"></span></label><label class="field"><span>Meditation reminder</span><span class="inp"><input type="time" name="rm" value="${esc(hq.mind.reminder.meditate)}"></span></label></div>
      <div class="formfoot"><span class="hint small">Clear a template's name to remove it; entries keep their questions. Reminders are optional, only come on days you haven't written or meditated, and never show anything you wrote. Leave a time empty for none.</span><button type="submit" class="btn">Save</button></div>
    </form></details>`;
}
R.forms["journal-templates"] = (f) => {
  const hq = hqOf(H.state());
  const templates = [];
  for (let i = 0; f.elements[`n${i}`]; i++) {
    const name = f.elements[`n${i}`].value.trim();
    const prompts = f.elements[`p${i}`].value.split("\n").map((x) => x.trim()).filter(Boolean);
    if (name && prompts.length) templates.push({ id: f.elements[`id${i}`].value || undefined, name, prompts });
  }
  saveHQ({ ...hq, mind: { ...hq.mind, templates, reminder: { journal: f.elements.rj.value, meditate: f.elements.rm.value } } });
  H.toast("Saved");
};

/**
 * What a topic has actually had: notes, reviews and time recorded against it
 * (time entries whose project or note names it). Progress from activity, not a score.
 */
function topicActivity(ctx, t, notes) {
  const st = ctx.state, k = ctx.today, since = addDays(k, -30);
  const mine = notes.filter((n) => n.topicId === t.id);
  const reviewing = mine.filter((n) => n.review);
  const dueNow = reviewing.filter((n) => !n.due || n.due <= k).length;
  const name = t.name.toLowerCase();
  const entries = list(st, "timeentry").filter((e) => e.start.slice(0, 10) >= since && (`${e.project || ""} ${e.note || ""}`.toLowerCase().includes(name)));
  const minutes = entries.reduce((n, e) => n + (e.end ? (Date.parse(e.end) - Date.parse(e.start)) / 60000 : 0), 0);
  const goal = t.goalId ? byId(st, "goal", t.goalId) : null;
  const added30 = mine.filter((n) => (n.createdAt || "").slice(0, 10) >= since).length;
  const studied = list(st, "study").filter((x) => x.topicId === t.id && x.date >= since && x.date <= k).reduce((n, x) => n + (x.minutes || 0), 0);
  const steps = t.steps || [];
  return `<div class="topic-act">
    ${t.objective ? `<p class="t-obj"><em>Aim</em>${esc(t.objective)}</p>` : ""}
    <div class="hq-stats"><div class="hq-stat"><span class="hs-l">Notes, last 30 days</span><b class="hs-v">${added30}</b><span class="hs-s">${plural(mine.length, "note")} in all</span></div>
      <div class="hq-stat"><span class="hs-l">In review</span><b class="hs-v">${reviewing.length}</b><span class="hs-s">${dueNow ? `${dueNow} due now` : "none due"}</span></div>
      <div class="hq-stat"><span class="hs-l">Time recorded, 30 days</span><b class="hs-v">${minutes ? dur(Math.round(minutes)) : "—"}</b><span class="hs-s">${minutes ? "from your time log" : "name the topic in a timer's project to count it"}</span></div>
      <div class="hq-stat"><span class="hs-l">Study sessions, 30 days</span><b class="hs-v">${studied ? dur(studied) : "—"}</b><span class="hs-s">${studied ? "sessions you logged" : "log one with “Log study”"}</span></div></div>
    ${studyChart(st, k, t.id)}
    ${steps.length ? `<ol class="kn-steps">${steps.map((x) => `<li class="${x.done ? "done" : ""}">${icon(x.done ? "check" : "dot")}<span>${esc(x.title || "")}</span></li>`).join("")}</ol><p class="hint small">Your roadmap for this subject: ${steps.filter((x) => x.done).length} of ${steps.length} steps done.</p>` : ""}
    ${goal ? `<p class="hint small">Part of the goal <a href="#/goals?s=${esc(goal.status)}">${esc(goal.title)}</a>.</p>` : ""}
  </div>`;
}

function promptsCard(hq) {
  return `<details class="card jprompts"><summary>${icon("sliders")}<span>Reflection questions</span></summary>
    <form data-form="journal-prompts">
      <label class="field wide"><span>Morning (one per line)</span><span class="inp ta"><textarea name="morning" rows="3">${esc(hq.mind.prompts.morning.join("\n"))}</textarea></span></label>
      <label class="field wide"><span>Evening (one per line)</span><span class="inp ta"><textarea name="evening" rows="5">${esc(hq.mind.prompts.evening.join("\n"))}</textarea></span></label>
      <label class="chk"><input type="checkbox" name="on"${hq.mind.promptsOn ? " checked" : ""}><i></i>Show these questions in morning and evening entries</label>
      <div class="formfoot"><span class="hint small">Earlier entries keep the questions they were written with.</span><button type="submit" class="btn">Save questions</button></div>
    </form></details>`;
}

R.acts["journal-done"] = () => {
  const f = document.querySelector("[data-jform]");
  clearTimeout(jStatusTimer); jPending = null;
  if (f) saveEditor(f, { quiet: true });
  history.replaceState(null, "", "#/journal");
  H.setRouteParams({});
  return false;
};
R.forms["journal-search"] = (f) => { H.setRouteParams({ q: f.elements.q.value.trim() }); };
R.acts["journal-clear"] = () => { H.setRouteParams({}); return false; };
R.forms["journal-prompts"] = (f) => {
  const hq = hqOf(H.state());
  const lines = (v) => v.split("\n").map((s) => s.trim()).filter(Boolean).slice(0, 10);
  const next = { ...hq, mind: { ...hq.mind, prompts: { morning: lines(f.elements.morning.value), evening: lines(f.elements.evening.value) }, promptsOn: f.elements.on.checked } };
  saveHQ(next);
  H.toast("Questions saved");
};
R.acts["journal-export"] = () => {
  const st = H.state();
  const all = list(st, "journal").filter((j) => !isDemo(j)).sort((a, b) => a.date.localeCompare(b.date));
  if (!all.length) { H.toast(st.demo ? "These are sample entries: there's nothing of yours to export yet." : "No entries to export yet."); return false; }
  const md = [`# Journal`, `Exported ${new Date().toLocaleString()} · ${plural(all.length, "entry", "entries")}`, ""];
  for (const j of all) {
    const p = parseKey(j.date);
    md.push(`## ${WD_LONG[p.getDay()]}, ${MO_LONG[p.getMonth()]} ${p.getDate()}, ${p.getFullYear()}${j.title ? ` — ${j.title}` : ""}`, `*${MODES[j.mode] || "Entry"}*${j.mood ? ` · ${j.mood}` : ""}${j.tags?.length ? ` · ${j.tags.map((t) => `#${t}`).join(" ")}` : ""}`, "");
    for (const a of j.answers || []) if (a.answer) md.push(`**${a.prompt}**`, "", a.answer, "");
    if (j.body) md.push(j.body, "");
  }
  const blob = new Blob([md.join("\n")], { type: "text/markdown" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `journal-${nowKey()}.md`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  return false;
};

/* ── Learning ──────────────────────────────────────────────────────────── */

const NKIND = { note: "Note", takeaway: "Takeaway", question: "Question", resource: "Resource" };

R.pages.learning = {
  title: "Learning",
  render: (ctx) => {
    const st = ctx.state, k = ctx.today;
    const topics = list(st, "topic");
    const notes = list(st, "note");
    const due = dueForReview(notes, k);
    const t = ctx.params?.t && byId(st, "topic", ctx.params.t);
    const shown = (t ? notes.filter((n) => n.topicId === t.id) : notes).sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
    const inReview = notes.filter((n) => n.review);
    const nextDue = inReview.filter((n) => n.due > k).sort((a, b) => a.due.localeCompare(b.due))[0];
    const order = { active: 0, someday: 1, paused: 2, done: 3 };
    const books = list(st, "book");
    return `${header(ctx, { title: "Study & review", actions: `<button type="button" class="btn ghost" data-act="kn-quiz"${t ? ` data-t="${esc(t.id)}"` : ""}>${icon("play")}<span>Quiz</span></button><button type="button" class="btn" data-act="kn-study"${t ? ` data-t="${esc(t.id)}"` : ""}>${icon("clock")}<span>Log study</span></button><button type="button" class="btn" data-act="hq-new" data-kind="topic">${icon("plus")}<span>Subject</span></button><button type="button" class="btn primary" data-act="hq-new" data-kind="note" data-preset='${esc(JSON.stringify(t ? { topicId: t.id } : {}))}'>${icon("plus")}<span>Note</span></button>` })}
    <section class="card rev-hero">
      <div><span class="hs-l">Spaced review</span><b class="rev-n">${due.length ? plural(due.length, "note") : "All caught up"}</b><span class="hs-s">${due.length ? "ready to review: a few minutes" : nextDue ? `next one ${relDays(nextDue.due, k)}` : inReview.length ? "" : "Tick “Help me remember this” on a note to add it"}</span></div>
      ${due.length ? `<button type="button" class="btn primary" data-act="rev-start">${icon("play")}<span>Start review</span></button>` : ""}
    </section>
    <div class="hq-cols">
      <div class="col">
        <section class="card">
          <div class="cardhead"><h2 data-ico="bulb">${t ? esc(t.name) : "Notes"} <span class="sub">${plural(shown.length, "note")}</span></h2>${t ? `<button type="button" class="linkbtn" data-act="learn-topic" data-t="">All notes</button>` : ""}</div>
          ${t ? topicActivity(ctx, t, notes) : ""}
          ${shown.length ? `<ul class="hq-list">${shown.map((n) => `<li><a class="hq-row" href="#/note?id=${encodeURIComponent(n.id)}"><span class="rt"><b>${esc(n.title)}</b><span>${[NKIND[n.kind], !t && n.topicId ? byId(st, "topic", n.topicId)?.name : "", n.bookId ? `from ${books.find((b) => b.id === n.bookId)?.title || "a book"}` : "", n.review ? (n.due && n.due > k ? `review ${relDays(n.due, k)}` : "due for review") : ""].filter(Boolean).map(esc).join(" · ")}</span></span>${n.review ? icon("repeat") : ""}</a></li>`).join("")}</ul>`
            : empty({ ico: "bulb", title: "No notes yet", text: "Takeaways, questions and resources: whatever you want to keep." })}
        </section>
      </div>
      <div class="col">
        <section class="card">
          <div class="cardhead"><h2 data-ico="target">Topics</h2></div>
          ${topics.length ? `<ul class="topics">${[...topics].sort((a, b) => order[a.status] - order[b.status]).map((x) => `<li class="${x.id === t?.id ? "on" : ""}"><button type="button" class="linkish" data-act="learn-topic" data-t="${esc(x.id)}"><b>${esc(x.name)}</b><span>${esc(x.kind)} · ${esc(x.status)}${x.progress != null ? ` · ${x.progress}%` : ""} · ${plural(notes.filter((n) => n.topicId === x.id).length, "note")}</span></button>${x.progress != null ? bar(x.progress / 100, `${x.name}: ${x.progress}%`) : ""}<button type="button" class="pri-x" data-act="hq-edit" data-kind="topic" data-id="${esc(x.id)}" aria-label="Edit ${esc(x.name)}">${icon("edit")}</button></li>`).join("")}</ul>`
            : empty({ ico: "target", title: "No topics yet", text: "A topic, course, skill or project you're working on." })}
          <p class="hint small">Progress is whatever you set it to. Nothing here is graded.</p>
        </section>
      </div>
    </div>`;
  },
};
R.acts["learn-topic"] = (el) => { H.setRouteParams(el.dataset.t ? { t: el.dataset.t } : {}); return false; };

/* the review session: one card at a time */
R.acts["rev-start"] = () => {
  const ids = dueForReview(list(H.state(), "note"), H.ctx().today).map((n) => n.id);
  if (!ids.length) return false;
  H.openPanel({ kind: "review", ids, i: 0, shown: false, done: 0 });
  return false;
};
R.panels.review = (ctx, p) => {
  const n = p.i < p.ids.length ? byId(ctx.state, "note", p.ids[p.i]) : null;
  if (!n) {
    const next = list(ctx.state, "note").filter((x) => x.review && x.due > ctx.today).sort((a, b) => a.due.localeCompare(b.due))[0];
    return `<div class="qk rev"><header><div><div class="eyebrow">Spaced review</div><h2>Done</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
      <p>${plural(p.done, "note")} reviewed.${next ? ` The next one comes back ${relDays(next.due, ctx.today)}.` : ""}</p><div class="med-acts"><button type="button" class="btn primary" data-close>Close</button></div></div>`;
  }
  const topic = n.topicId ? byId(ctx.state, "topic", n.topicId) : null;
  return `<div class="qk rev">
    <header><div><div class="eyebrow">${p.i + 1} of ${p.ids.length}${topic ? ` · ${esc(topic.name)}` : ""}</div><h2>${esc(n.title)}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    ${p.shown ? `<div class="rev-body">${n.body ? esc(n.body).replace(/\n/g, "<br>") : `<span class="hint">No details written for this one.</span>`}${n.url ? `<p><a href="${esc(n.url)}" target="_blank" rel="noopener noreferrer">${esc(n.url)}</a></p>` : ""}</div>
      <p class="hint small">How well did you remember it?</p>
      <div class="rev-grades">${[["again", "Forgot"], ["hard", "Hard"], ["good", "Good"], ["easy", "Easy"]].map(([g, l]) => `<button type="button" class="btn${g === "good" ? " primary" : ""}" data-act="rev-grade" data-g="${g}">${l}</button>`).join("")}</div>`
      : `<p class="hint">Try to recall it, then reveal.</p><div class="med-acts"><button type="button" class="btn primary" data-act="rev-show">Reveal</button></div>`}
  </div>`;
};
R.acts["rev-show"] = () => { const p = H.panel(); if (p?.kind === "review") { p.shown = true; H.refreshPanel(); } return false; };
R.acts["rev-grade"] = (el) => {
  const p = H.panel();
  if (p?.kind !== "review") return false;
  const n = byId(H.state(), "note", p.ids[p.i]);
  if (n) saveRecord("note", reviewed(n, el.dataset.g, H.ctx().today), { silent: true });
  p.i += 1; p.shown = false; p.done += 1;
  H.refreshPanel();
  return false;
};

/* ── Decisions ─────────────────────────────────────────────────────────── */

R.pages.decisions = {
  title: "Decisions",
  render: (ctx) => {
    const st = ctx.state, k = ctx.today;
    const all = list(st, "decision").sort((a, b) => (b.date || "").localeCompare(a.date || ""));
    const due = all.filter((d) => d.status === "open" && d.reviewOn && d.reviewOn <= k);
    const open = all.filter((d) => d.status === "open" && !due.includes(d));
    const done = all.filter((d) => d.status === "reviewed");
    const card = (d) => `<li><a class="dcard card" href="#/decision?id=${encodeURIComponent(d.id)}">
      <span class="dc-h"><b>${esc(d.title)}</b>${d.status === "reviewed" ? chip("Reviewed", "ok") : d.reviewOn && d.reviewOn <= k ? chip("Review due", "warn") : d.reviewOn ? chip(`Review ${relDays(d.reviewOn, k)}`, "calm") : ""}</span>
      ${d.chosen ? `<span class="dc-l"><em>Chose</em>${esc(d.chosen)}</span>` : ""}
      ${d.reasoning ? `<span class="dc-l"><em>Because</em>${esc(d.reasoning.slice(0, 240))}</span>` : ""}
      ${d.expected ? `<span class="dc-l"><em>Expected</em>${esc(d.expected)}</span>` : ""}
      ${d.status === "reviewed" && d.outcome ? `<span class="dc-l"><em>Outcome</em>${esc(d.outcome)}</span>` : ""}
      <span class="dc-m">${[d.date ? shortDate(d.date) : "", d.area, d.confidence != null ? `${d.confidence}% confident at the time` : "", (d.criteria || []).length ? `${d.criteria.length} criteria weighed` : ""].filter(Boolean).map(esc).join(" · ")}</span>
    </a></li>`;
    return `${header(ctx, { title: "Decisions", sub: `${icon("lock")} A private record of important decisions: what you knew, what you expected, and later, what happened. Left out of the off-site backup link unless you allow it.`, actions: `<button type="button" class="btn primary" data-act="hq-new" data-kind="decision" data-preset='${esc(JSON.stringify({ date: k, status: "open", reviewOn: addDays(k, 90) }))}'>${icon("plus")}<span>Record a decision</span></button>` })}
    ${all.length ? `${due.length ? `<h3 class="sec-h">Ready to review</h3><ul class="dlist">${due.map(card).join("")}</ul>` : ""}
      ${open.length ? `<h3 class="sec-h">Open</h3><ul class="dlist">${open.map(card).join("")}</ul>` : ""}
      ${done.length ? `<h3 class="sec-h">Reviewed</h3><ul class="dlist">${done.map(card).join("")}</ul>` : ""}`
      : `<section class="card">${empty({ ico: "decision", title: "No decisions recorded", text: "Write down a big decision while it's fresh: the options, what you chose, what you expect. Set a date to look back. Nothing here is judged or scored.", action: `<button type="button" class="btn primary" data-act="hq-new" data-kind="decision" data-preset='${esc(JSON.stringify({ date: k, status: "open", reviewOn: addDays(k, 90) }))}'>${icon("plus")}<span>Record one</span></button>` })}</section>`}`;
  },
};

export { daysBetween, isKey };
