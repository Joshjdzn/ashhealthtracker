/* Ask Ash (#/ask): questions about your own records, answered by Claude
   with read-only tools (server/assistant.mjs). Off until you turn it on;
   it sees only the categories you tick; every answer lists what was sent.
   Anything it suggests is a button you may press. The conversation lives
   in this page only unless you press Save (an "askchat" record, private).
   Sprint 11: more kinds of suggestion (reminder, checklist, note draft,
   decision), each saved only when pressed and reported only once the save
   is confirmed; the tools each answer used; notes you write for Ash to
   keep in mind; the department you came from as context. Paused while you
   explore sample data: it answers from your real records, so nothing is
   asked, counted or kept then (js/store.js refuses /api/ask as well). */
import { esc, icon, header, empty, dateText, timeText } from "./kit.js";
import { R, H, saveHQ, saveRecord, deleteRecord } from "./registry.js";
import { hqOf, ASK_MODELS } from "./records.js";
import { deptOf, deptById } from "./depts.js";
import { canSpeak, speak, stopSpeaking, pauseSpeaking, resumeSpeaking, speechPrefs, onSpeech, speakingKey, isPaused } from "./speech.js";

// the same list the server uses (server/assistant.mjs AI_CATS), with what each sends
const CATS = [
  ["time", "Tasks and calendar", "Task titles, due dates and status; event titles, times and places."],
  ["goals", "Goals and habits", "Goal titles, status and target dates; habit names."],
  ["lifestyle", "Home, supplies, renewals and purchases", "Titles, due dates and status."],
  ["travel", "Trips", "Trip names, dates and destinations; bookings' type, name, time and status; preparation left, packing progress, budget and recorded costs. Never confirmation codes, seats, notes or travel documents."],
  ["finance", "Money", "Monthly totals by category; bills and subscriptions with amounts and dates; card, loan and expected payments for the next 30 days; loan balances; who owes whom from shared costs. Never account numbers or connection details, and Ask Ash can't move money or cancel anything."],
  ["mail", "Email", "Only the subject, sender, date and short preview of matching email, marked as untrusted."],
];
const chat = { turns: [], busy: false, error: null, from: null, savedId: null };
// the department you were in before opening Ask Ash (sent as context: its name only)
R.onDraw.push((ctx) => { const page = ctx?.page || H.ctx().page; if (page && page !== "ask") { const d = deptOf(page)?.id; chat.last = d && d !== "overview" ? d : null; } });
const TOOL_NAMES = { find_records: "your records", tasks: "tasks", calendar: "calendar", goals: "goals", spending: "spending", subscriptions: "subscriptions", money_overview: "money dates", trips: "trips", search_email: "email", attention: "what needs attention", spending_change: "spending change", travel_conflicts: "trip clashes", week_ahead: "the week ahead" };
const PROP = {
  task: { ico: "plus", verb: "Add task" }, event: { ico: "calendar", verb: "Add event" }, reminder: { ico: "bell", verb: "Add reminder" },
  checklist: { ico: "check", verb: "Save checklist" }, note: { ico: "edit", verb: "Save draft as a note" }, decision: { ico: "scale", verb: "Compare in a decision" },
};
const meta = { usage: null, at: 0, log: null, logNext: null, logLoading: false };
function loadUsage(force = false) {
  if (!force && meta.usage && Date.now() - meta.at < 30_000) return;
  meta.at = Date.now();
  H.api.askUsage().then((u) => { meta.usage = u; if (H.ctx().page === "ask") H.render(); }).catch(() => {});
}
const num = (n) => Number(n || 0).toLocaleString("en-US");

function settingsCard(hq, open) {
  const ai = hq.ai;
  return `<details class="card ask-set"${open ? " open" : ""}><summary><b>${ai.on ? "What Ash may see" : "Turn Ash on"}</b><span>${ai.on ? `${CATS.filter(([k]) => ai.allow[k]).length} of ${CATS.length} categories` : "Off: nothing is sent anywhere"}</span></summary>
    <form data-form="ask-set" class="ask-form">
      <label class="hq-check gcp-send"><input type="checkbox" name="on"${ai.on ? " checked" : ""}> <span><b>Let Ash answer questions with Claude</b><em>Questions, and the parts of your records needed to answer them, are sent to Anthropic's API with the key in Settings → Food lookup. How Anthropic handles API data is in its commercial terms. Turn it off any time.</em></span></label>
      <p class="hs-l">Ash may see</p>
      <div class="ask-cats">${CATS.map(([k, l, d]) => `<label class="hq-check"><input type="checkbox" name="c_${k}"${ai.allow[k] ? " checked" : ""}> <span><b>${esc(l)}</b><em>${esc(d)}</em></span></label>`).join("")}</div>
      <p class="hint small">${icon("lock")} Never sent: journal entries, health logs, document files, and anything marked private. Ash can read and suggest; it can't change, send, delete or pay for anything.</p>
      <p class="hs-l">Model and limits</p>
      <div class="hq-fields ask-lim">
        <label class="field wide"><span>Model</span><span class="inp"><select name="model">${ASK_MODELS.map((m) => `<option value="${m.id}"${(ai.model || ASK_MODELS[0].id) === m.id ? " selected" : ""}>${esc(m.label)}: ${esc(m.note)}</option>`).join("")}</select></span></label>
        <label class="field"><span>Questions a day</span><span class="inp"><input name="daily" type="number" min="1" max="500" inputmode="numeric" value="${ai.limits.daily}"></span></label>
        <label class="field"><span>Tokens a month</span><span class="inp"><input name="monthly" type="number" min="10000" max="50000000" step="10000" inputmode="numeric" value="${ai.limits.monthlyTokens}"></span></label>
        <label class="field"><span>Look-ups per question</span><span class="inp"><select name="steps">${[1, 2, 3, 4, 5, 6].map((n) => `<option value="${n}"${ai.limits.steps === n ? " selected" : ""}>${n}</option>`).join("")}</select></span></label>
        <label class="field"><span>Longest answer</span><span class="inp"><select name="maxTokens">${[[1000, "Short"], [2000, "Medium"], [4000, "Long"], [8000, "Very long"]].map(([v, l]) => `<option value="${v}"${ai.limits.maxTokens === v ? " selected" : ""}>${l}</option>`).join("")}</select></span></label>
      </div>
      ${meta.usage ? `<p class="hint small ask-use">Today ${num(meta.usage.today.requests)} of ${num(ai.limits.daily)} questions · this month ${num(meta.usage.month.tokens)} of ${num(ai.limits.monthlyTokens)} tokens. Anthropic bills by tokens; your Anthropic Console shows the cost.${meta.usage.keySet ? "" : " <b>No API key yet</b> (Settings → Food lookup)."}</p>` : ""}
      <p class="hs-l">Things to keep in mind</p>
      <label class="field wide"><span>One per line, up to 20. Sent with each question while Ash is on; edit or clear them any time.</span><span class="inp"><textarea name="memory" rows="3" maxlength="6400" placeholder="I work from home on Fridays&#10;Prefer short answers">${esc((ai.memory || []).join("\n"))}</textarea></span></label>
      <label class="hq-check"><input type="checkbox" name="log"${ai.log !== false ? " checked" : ""}> <span><b>Keep a record of what was sent</b><em>For 30 days, encrypted on the server: each question, exactly what Ash looked up and sent, and the answer. Read it below.</em></span></label>
      <div class="formfoot"><button type="submit" class="btn primary">Save</button></div>
    </form>
  </details>`;
}

/** Each question's record: the question, every look-up exactly as it was sent, the answer and the tokens. */
function sentLog() {
  const head = `<summary><b>What was sent</b><span>${meta.log ? `${meta.log.length}${meta.logNext ? "+" : ""} in the last 30 days` : "Your last 30 days"}</span></summary>`;
  if (!meta.log) return `<details class="card ask-set ask-sentlog" data-ask-log>${head}<p class="hint small">Opening…</p></details>`;
  const when = (iso) => new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
  return `<details class="card ask-set ask-sentlog" data-ask-log open>${head}
    ${meta.log.length ? `<ol class="ask-rec">${meta.log.map((e) => `<li><details><summary><span class="ask-rq">${esc(e.question)}</span><em>${esc(when(e.at))} · ${esc(ASK_MODELS.find((m) => m.id === e.model)?.label || e.model)} · ${num((e.tokens?.input || 0) + (e.tokens?.output || 0))} tokens${e.calls?.length ? ` · ${e.calls.length} look-up${e.calls.length === 1 ? "" : "s"}` : " · nothing from your records"}</em></summary>
      ${(e.calls || []).map((c) => `<div class="ask-call"><b>${esc(c.tool)}</b> <span>${esc(c.sent === "nothing" ? "nothing sent" : c.sent)}</span><pre>${esc(c.result)}</pre></div>`).join("")}
      <p class="ask-ra"><b>Answer:</b> ${esc(e.answer || "(none)")}</p></details></li>`).join("")}</ol>` : `<p class="hint small">Nothing yet. Each question you ask is recorded here${hqOf(H.state()).ai.log === false ? " once the record is switched on above" : ""}.</p>`}
    <div class="formfoot">${meta.logNext ? `<button type="button" class="btn ghost" data-act="ask-log-more">Older</button>` : ""}${meta.log.length ? `<button type="button" class="btn ghost danger" data-act="ask-log-clear">Clear the record</button>` : ""}</div>
  </details>`;
}
function loadLog(more = false) {
  if (meta.logLoading) return;
  meta.logLoading = true;
  H.api.askLog(more ? meta.logNext : null).then((r) => { meta.log = more ? [...(meta.log || []), ...r.entries] : r.entries; meta.logNext = r.next; })
    .catch(() => { meta.log = meta.log || []; }).finally(() => { meta.logLoading = false; if (H.ctx().page === "ask") H.render(); });
}
R.acts["ask-log-more"] = () => { loadLog(true); return false; };
R.acts["ask-log-clear"] = () => {
  if (!confirm("Clear the record of what Ask Ash sent? This can't be undone.")) return false;
  H.api.askLogClear().then(() => { meta.log = []; meta.logNext = null; H.render(); H.toast("Cleared"); }).catch((e) => H.toast(e.message));
  return false;
};
document.addEventListener("toggle", (e) => { if (e.target.matches?.("[data-ask-log]") && e.target.open && !meta.log) loadLog(); }, true);

R.pages.ask = {
  title: "Ask Ash",
  render: (ctx) => {
    const hq = hqOf(ctx.state);
    const head = header(ctx, { title: "Ask Ash", sub: "Questions about your own days, plans and records. Ash reads only what you allow, and never acts for you." });
    if (ctx.state.explore) return `${head}<section class="card">${empty({ ico: "spark", title: "Ask Ash is paused while you explore", text: "Ash answers from your real records, and you're looking at sample data, so its answers wouldn't match what you see. Nothing is sent while you explore, so there's no cost and nothing is added to its record of what was sent. Choose “Back to my data” to ask it." })}</section>`;
    if (!hq.ai.on) return `${head}<section class="card">${empty({ ico: "spark", title: "Ash is off", text: "Turn it on below and choose what it may look at. Until then nothing is sent anywhere, and everything else in Ash HQ works the same." })}</section>${settingsCard(hq, true)}`;
    const turns = chat.turns.map((t, i) => t.role === "user" ? `<li class="ask-q"><p>${esc(t.text)}</p></li>`
      : `<li class="ask-a"><span class="ask-av">${icon("spark")}</span><div><p>${esc(t.text).replace(/\n/g, "<br>")}</p>
          ${sayControls(i)}
          ${t.proposals?.length ? `<div class="ask-props">${t.proposals.map((p, j) => propButton(p, i, j)).join("")}</div>` : ""}
          ${t.links?.length ? `<nav class="ask-links" aria-label="Records this answer used">${t.links.filter((l) => /^#\/[\w?=&%.-]*$/.test(l.href)).map((l) => `<a class="srcchip" href="${esc(l.href)}">${icon("link")}<span>${esc(l.label)}</span></a>`).join("")}</nav>` : ""}
          <em class="ask-sent">${t.sent?.length ? `Sent to answer: ${esc(t.sent.join(", "))}.` : "Nothing from your records was sent for this answer."}${t.tools?.length ? ` Looked at: ${esc(t.tools.filter((x) => !x.startsWith("propose_")).map((x) => TOOL_NAMES[x] || x).join(", ") || "nothing")}.` : ""}${t.memoryUsed ? ` With your ${t.memoryUsed} note${t.memoryUsed === 1 ? "" : "s"}.` : ""}${t.tokens ? ` ${num(t.tokens.input + t.tokens.output)} tokens.` : ""}</em></div></li>`).join("");
    return `${head}
      <section class="card ask">
        ${chat.turns.length ? `<ol class="ask-log">${turns}</ol>` : `<div class="ask-start"><p>Try:</p><div class="ask-try">${["What needs my attention today?", "What do I still need to do before my trip?", "Who owes me money?", "How has my spending changed this month?", "Which goals are behind?", "Where could I save time next week?"].map((q) => `<button type="button" class="srcchip" data-act="ask-try" data-q="${esc(q)}">${esc(q)}</button>`).join("")}</div></div>`}
        ${chat.busy ? `<p class="ask-busy">${icon("spark")} Thinking…</p>` : ""}
        ${chat.error ? `<p class="ix-err">${esc(chat.error)}</p>` : ""}
        <form class="ask-in" data-form="ask"><span class="inp"><input name="q" placeholder="Ask about your tasks, calendar, money, trips…" autocomplete="off" maxlength="1000"${chat.busy ? " disabled" : ""}></span>${canListen() ? `<button type="button" class="btn ghost ask-mic${micOn() ? " on" : ""}" data-act="ask-mic" aria-pressed="${micOn()}" aria-label="${micOn() ? "Stop listening" : "Ask by voice"}" title="Ask by voice (your browser's speech recognition)"${chat.busy ? " disabled" : ""}>${icon("mic")}</button>` : ""}<button type="submit" class="btn primary"${chat.busy ? " disabled" : ""}>${icon("send")}<span>Ask</span></button></form>
        <p class="ask-live" role="status" aria-live="polite"${micOn() ? "" : " hidden"}><i></i><span>Listening… ask your question</span></p>
        ${fromChip()}
        ${chat.turns.length ? `<div class="ask-foot">${chat.turns.some((t) => t.role === "assistant") ? `<button type="button" class="linkbtn" data-act="ask-save">${icon("bookmark")}<span>${chat.savedId ? "Update saved conversation" : "Save conversation"}</span></button>` : ""}<button type="button" class="linkbtn ask-clear" data-act="ask-clear">Start over</button></div>` : ""}
      </section>
      ${savedList(ctx)}
      ${settingsCard(hq, false)}
      ${sentLog()}`;
  },
  mount: (view, ctx) => { if (ctx?.state?.explore) return; loadUsage(); if (!chat.busy) view.querySelector('.ask-in input')?.focus({ preventScroll: true }); const log = view.querySelector(".ask-log"); if (log) log.lastElementChild?.scrollIntoView({ block: "nearest" }); },
};
R.forms["ask-set"] = (f) => {
  const hq = hqOf(H.state());
  const allow = Object.fromEntries(CATS.filter(([k]) => f.elements[`c_${k}`]?.checked).map(([k]) => [k, true]));
  const n = (k, d) => (f.elements[k] ? Number(f.elements[k].value) || d : d);
  const memory = f.elements.memory ? f.elements.memory.value.split("\n").map((x) => x.trim()).filter(Boolean).slice(0, 20) : hq.ai.memory;
  saveHQ({ ...hq, ai: { ...hq.ai, on: f.elements.on.checked, allow, memory, ...(f.elements.model ? { model: f.elements.model.value } : {}), log: f.elements.log ? f.elements.log.checked : hq.ai.log,
    limits: { daily: n("daily", hq.ai.limits.daily), monthlyTokens: n("monthly", hq.ai.limits.monthlyTokens), steps: n("steps", hq.ai.limits.steps), maxTokens: n("maxTokens", hq.ai.limits.maxTokens) } } });
  H.toast(f.elements.on.checked ? "Saved. Ash only sees what's ticked." : "Ash is off: nothing is sent.");
};
function send(q, byVoice = false) {
  if (!q || chat.busy) return;
  stopSpeaking();
  chat.turns.push({ role: "user", text: q });
  chat.busy = true; chat.error = null; H.render();
  H.api.ask(chat.turns.map((t) => ({ role: t.role, text: t.text })), chat.from || undefined).then((r) => {
    chat.turns.push({ role: "assistant", text: r.answer || "I couldn't find an answer.", proposals: (r.proposals || []).filter((p) => PROP[p?.type]), sent: r.sent || [], links: Array.isArray(r.links) ? r.links.slice(0, 8) : [],
      tools: Array.isArray(r.tools) ? r.tools.slice(0, 20).map(String) : [], tokens: r.tokens && Number.isFinite(r.tokens.input) ? { input: r.tokens.input, output: r.tokens.output || 0 } : null, memoryUsed: Number(r.memoryUsed) || 0 });
    meta.log = null; loadUsage(true);
    // read aloud only if you chose it (Personalize → Spoken replies); the text is on screen either way
    const mode = speechPrefs().mode;
    if (mode === "always" || (mode === "voice" && byVoice)) speak(chat.turns.at(-1).text, `a${chat.turns.length - 1}`);
  }).catch((e) => { chat.error = e.message; chat.turns.pop(); }).finally(() => { chat.busy = false; if (H.ctx().page === "ask") H.render(); });
}
R.forms.ask = (f) => { const q = f.elements.q.value.trim(); f.elements.q.value = ""; send(q, chat.byVoice === q); chat.byVoice = null; };
R.acts["ask-try"] = (el) => { send(el.dataset.q); return false; };

/* ── Sprint 12: listen to an answer, and ask by voice ──
   Spoken replies use the device's own voices (hq/speech.js); each answer has Listen, Pause and Stop, and the text is
   always there. Asking by voice uses the browser's speech recognition once, for one question (never continuous);
   the words land in the box and are sent as if typed, so you see exactly what was heard. */
function sayControls(i) {
  if (!canSpeak()) return "";
  const key = `a${i}`, on = speakingKey() === key, paused = on && isPaused();
  return `<div class="ask-say" data-say="${key}" role="group" aria-label="Listen to this answer">
    <button type="button" class="linkbtn" data-act="ask-say" data-i="${i}" aria-pressed="${on}">${icon(on && !paused ? "pause" : "play")}<span>${on ? (paused ? "Resume" : "Pause") : "Listen"}</span></button>
    ${on ? `<button type="button" class="linkbtn" data-act="ask-say-stop">${icon("stop")}<span>Stop</span></button>` : ""}</div>`;
}
R.acts["ask-say"] = (el) => {
  const i = Number(el.dataset.i), key = `a${i}`;
  if (speakingKey() === key) { if (isPaused()) resumeSpeaking(); else pauseSpeaking(); return false; }
  if (!speak(chat.turns[i]?.text || "", key)) H.toast("No voice on this device is available. You can allow online voices in Personalize.");
  return false;
};
R.acts["ask-say-stop"] = () => { stopSpeaking(); return false; };
// redraw just the controls when reading starts, pauses or ends (a full redraw would move focus)
onSpeech(() => { for (const box of document.querySelectorAll("[data-say]")) box.outerHTML = sayControls(Number(box.dataset.say.slice(1))); });

const MIC_OK = "ash.mic.ok"; // shared with Quick capture's dictation: one explanation, once per device
const SR = () => (typeof window !== "undefined" && (window.SpeechRecognition || window.webkitSpeechRecognition)) || null;
const canListen = () => !!SR();
let rec = null, recTimer = null;
const micOn = () => !!rec;
function stopMic() {
  try { rec?.stop(); } catch { /* already stopped */ }
  rec = null; clearTimeout(recTimer);
  const b = document.querySelector(".ask-mic"); if (b) { b.classList.remove("on"); b.setAttribute("aria-pressed", "false"); b.setAttribute("aria-label", "Ask by voice"); }
  const live = document.querySelector(".ask-live"); if (live) live.hidden = true;
}
R.acts["ask-mic"] = (el) => {
  const Rec = SR(), form = el.closest("form"); if (!Rec || !form) return false;
  if (rec) { stopMic(); return false; }
  let ok = false; try { ok = localStorage.getItem(MIC_OK) === "1"; } catch { /* ask again */ }
  if (!ok) {
    if (!confirm("Ask with your voice?\n\nYour browser asks to use the microphone and listens for one question only (about 20 seconds at most). In some browsers the audio is processed by the browser maker's speech service. Nothing is recorded or kept; the words appear in the box first.")) return false;
    try { localStorage.setItem(MIC_OK, "1"); } catch { /* fine */ }
  }
  stopSpeaking();
  const input = form.elements.q;
  rec = new Rec(); rec.lang = navigator.language || "en-US"; rec.interimResults = true; rec.continuous = false; rec.maxAlternatives = 1;
  let heard = "", final = false;
  rec.onresult = (e) => { heard = ""; final = false; for (const r of e.results) { heard += r[0].transcript; final = r.isFinal; } input.value = heard.slice(0, 1000); };
  rec.onerror = (e) => { stopMic(); if (e.error === "not-allowed" || e.error === "service-not-allowed") H.toast("The microphone isn't allowed for this site. You can still type, or use your keyboard's dictation."); else if (e.error !== "aborted" && e.error !== "no-speech") H.toast("Listening stopped. You can type instead."); };
  rec.onend = () => {
    const q = input.value.trim(); stopMic();
    // send what was heard, marked as asked by voice (so a reply is read aloud if you chose "When I ask by voice")
    if (final && q) { chat.byVoice = q; form.requestSubmit(); } else input.focus();
  };
  try { rec.start(); } catch { stopMic(); return false; }
  el.classList.add("on"); el.setAttribute("aria-pressed", "true"); el.setAttribute("aria-label", "Stop listening");
  const live = form.parentElement.querySelector(".ask-live"); if (live) live.hidden = false;
  recTimer = setTimeout(stopMic, 20000);
  return false;
};
R.acts["ask-clear"] = () => { chat.turns = []; chat.error = null; chat.savedId = null; H.render(); return false; };

function propButton(p, i, j) {
  const d = PROP[p.type];
  if (!d) return "";
  const today = H.ctx().today;
  const when = p.due ? ` (due ${esc(dateText(p.due, today))})` : p.date ? ` (${esc(dateText(p.date, today))}${p.start || p.time ? `, ${esc(timeText(p.start || p.time))}` : ""})` : "";
  const extra = p.type === "checklist" ? ` · ${p.items.length} item${p.items.length === 1 ? "" : "s"}` : p.type === "decision" ? ` · ${p.options.length} options` : "";
  // after a save: the result as it actually came back, never assumed
  if (p.state === "saved") return `<a class="btn sm ok" href="${esc(p.href)}">${icon("check")}<span>Saved: ${esc(p.title)}</span></a>`;
  if (p.state === "sample") return `<span class="btn sm ghost" aria-disabled="true">${icon("info")}<span>Sample mode: not saved</span></span>`;
  if (p.state === "queued") return `<span class="btn sm ghost" aria-disabled="true">${icon("clock")}<span>Waiting to save: ${esc(p.title)}</span></span>`;
  if (p.state === "saving") return `<span class="btn sm ghost" aria-disabled="true">${icon("clock")}<span>Saving…</span></span>`;
  const preview = p.type === "checklist" ? `<ul class="ask-pv">${p.items.slice(0, 6).map((x) => `<li>${esc(x)}</li>`).join("")}${p.items.length > 6 ? `<li>…</li>` : ""}</ul>`
    : p.type === "note" && p.body ? `<p class="ask-pv">${esc(p.body.slice(0, 220))}${p.body.length > 220 ? "…" : ""}</p>`
    : p.type === "decision" ? `<p class="ask-pv">${esc(p.options.join(" / "))}</p>` : "";
  return `<div class="ask-prop${preview ? " has-pv" : ""}"><button type="button" class="btn sm" data-act="ask-prop" data-t="${i}" data-p="${j}">${icon(d.ico)}<span>${d.verb}: ${esc(p.title)}${when}${extra}</span></button>${p.state === "failed" ? `<em class="ix-err">Couldn't save. Press again to retry.</em>` : ""}${preview}</div>`;
}
/** What pressing a suggestion saves: through the same checked saveRecord as any form. */
function recordFor(p) {
  if (p.type === "reminder") return ["task", { title: p.title, due: p.date, ...(p.time ? { dueTime: p.time, remindAt: `${p.date}T${p.time}` } : {}) }];
  if (p.type === "checklist") return ["checklist", { title: p.title, items: p.items.map((text) => ({ text, done: false })) }];
  if (p.type === "note") return ["note", { title: p.title, body: p.body || "", kind: "note", aiDraft: true }];
  if (p.type === "decision") return ["decision", { title: p.title, options: p.options, status: "open" }];
  return null;
}
const HREF = { task: "#/tasks", checklist: "#/supplies", note: "#/knowledge", decision: "#/decisions" };
R.acts["ask-prop"] = (el) => {
  const t = chat.turns[Number(el.dataset.t)], p = t?.proposals?.[Number(el.dataset.p)];
  if (!p || p.state === "saving" || p.state === "saved") return false;
  // a task or event opens the ordinary form, filled in: you still choose to save it
  if (p.type === "event") { H.runAct("hq-new", { kind: "event", preset: JSON.stringify({ title: p.title, start: p.date, startTime: p.start || "09:00", endTime: p.end || "10:00" }) }); return false; }
  if (p.type === "task") { H.runAct("hq-new", { kind: "task", preset: JSON.stringify({ title: p.title, due: p.due || undefined }) }); return false; }
  const spec = recordFor(p);
  if (!spec) return false;
  p.state = "saving"; H.render();
  const rec = saveRecord(spec[0], spec[1], { quiet: true, onSaved: (res) => {
    p.state = res === "saved" ? "saved" : res === "queued" ? "queued" : res === "sample" ? "sample" : "failed";
    if (p.state === "saved") { p.href = HREF[spec[0]] || "#/"; H.toast(`Saved: ${p.title}`); }
    if (H.ctx().page === "ask") H.render();
  } });
  if (!rec) { p.state = "failed"; H.render(); }
  return false;
};

function fromChip() {
  const d = chat.from && deptById(chat.from);
  if (!d) return chat.last && !chat.turns.length ? `<p class="hint small ask-from"><button type="button" class="linkbtn" data-act="ask-from" data-d="${esc(chat.last)}">${icon("target")}<span>Ask about ${esc(deptById(chat.last)?.name || chat.last)}</span></button></p>` : "";
  return `<p class="hint small ask-from">${icon("target")}<span>Asking with ${esc(d.name)} in mind (only the department's name is sent).</span><button type="button" class="linkbtn" data-act="ask-from" data-d="">Remove</button></p>`;
}
R.acts["ask-from"] = (el) => { chat.from = el.dataset.d || null; return true; };

/** Saved conversations: kept only when you press Save; private; open or delete. */
function savedList(ctx) {
  const list = (ctx.state.library?.askchats || []).filter((c) => !c.archived).sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || ""))).slice(0, 12);
  if (!list.length) return "";
  const when = (iso) => (iso ? new Date(iso).toLocaleDateString([], { dateStyle: "medium" }) : "");
  return `<details class="card ask-set ask-saved"${chat.savedId ? " open" : ""}><summary><b>Saved conversations</b><span>${list.length}</span></summary>
    <ul class="ask-svl">${list.map((c) => `<li${c.id === chat.savedId ? ' class="on"' : ""}><button type="button" class="linkbtn" data-act="ask-open" data-id="${esc(c.id)}"><b>${esc(c.title)}</b><em>${esc(when(c.updatedAt))} · ${(c.turns || []).length} messages</em></button><button type="button" class="iconbtn" data-act="ask-del" data-id="${esc(c.id)}" aria-label="Delete ${esc(c.title)}">${icon("trash")}</button></li>`).join("")}</ul>
    <p class="hint small">${icon("lock")} Kept with your private items: left out of off-site copies unless you allow them.</p>
  </details>`;
}
R.acts["ask-save"] = () => {
  const turns = chat.turns.filter((t) => t.text).slice(-40).map((t) => ({ role: t.role, text: String(t.text).slice(0, 8000), ...(t.tools?.length ? { tools: t.tools } : {}) }));
  if (!turns.length) return false;
  const first = turns.find((t) => t.role === "user")?.text || "Conversation";
  const title = first.length > 80 ? `${first.slice(0, 77)}…` : first;
  const rec = saveRecord("askchat", { ...(chat.savedId ? { id: chat.savedId } : {}), title, turns, ...(chat.from ? { from: chat.from } : {}) }, { quiet: true, onSaved: (res) => {
    H.toast(res === "saved" ? "Conversation saved" : res === "queued" ? "Saved on this device; it will reach the server when you're online" : res === "sample" ? "Sample mode: not saved" : "Couldn't save the conversation");
    if (H.ctx().page === "ask") H.render();
  } });
  if (rec?.id) chat.savedId = rec.id;
  return false;
};
R.acts["ask-open"] = (el) => {
  const c = (H.state().library?.askchats || []).find((x) => x.id === el.dataset.id);
  if (!c) return false;
  chat.turns = (c.turns || []).map((t) => ({ role: t.role, text: t.text, tools: t.tools || [], proposals: [], sent: [], links: [], saved: true }));
  chat.savedId = c.id; chat.from = c.from || null; chat.error = null;
  return true;
};
R.acts["ask-del"] = (el) => {
  const c = (H.state().library?.askchats || []).find((x) => x.id === el.dataset.id);
  if (!c || !confirm(`Delete the saved conversation "${c.title}"?`)) return false;
  deleteRecord("askchat", c.id);
  if (chat.savedId === c.id) chat.savedId = null;
  return true;
};
