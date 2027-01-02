/* Ask Ash (#/ask): questions about your own records, answered by Claude
   with read-only tools (server/assistant.mjs). Off until you turn it on;
   it sees only the categories you tick; every answer lists what was sent.
   Anything it suggests is a button you may press. The conversation lives
   in this page only. Paused while you explore sample data: it answers from
   your real records, so nothing is asked, counted or kept then (js/store.js
   refuses /api/ask as well). */
import { esc, icon, header, empty } from "./kit.js";
import { R, H, saveHQ } from "./registry.js";
import { hqOf, ASK_MODELS } from "./records.js";

// the same list the server uses (server/assistant.mjs AI_CATS), with what each sends
const CATS = [
  ["time", "Tasks and calendar", "Task titles, due dates and status; event titles, times and places."],
  ["goals", "Goals and habits", "Goal titles, status and target dates; habit names."],
  ["lifestyle", "Home, supplies, renewals and purchases", "Titles, due dates and status."],
  ["travel", "Trips", "Trip names, dates and destinations; bookings' type, name, time and status; preparation left, packing progress, budget and recorded costs. Never confirmation codes, seats, notes or travel documents."],
  ["finance", "Money", "Monthly totals by category; bills and subscriptions with amounts and dates; card, loan and expected payments for the next 30 days; loan balances; who owes whom from shared costs. Never account numbers or connection details, and Ask Ash can't move money or cancel anything."],
  ["mail", "Email", "Only the subject, sender, date and short preview of matching email, marked as untrusted."],
];
const chat = { turns: [], busy: false, error: null };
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
          ${t.proposals?.length ? `<div class="ask-props">${t.proposals.map((p, j) => `<button type="button" class="btn sm" data-act="ask-prop" data-t="${i}" data-p="${j}">${icon(p.type === "event" ? "calendar" : "plus")}<span>${p.type === "event" ? "Add event: " : "Add task: "}${esc(p.title)}${p.due ? ` (due ${esc(p.due)})` : p.date ? ` (${esc(p.date)}${p.start ? ` ${esc(p.start)}` : ""})` : ""}</span></button>`).join("")}</div>` : ""}
          ${t.links?.length ? `<nav class="ask-links" aria-label="Records this answer used">${t.links.filter((l) => /^#\/[\w?=&%.-]*$/.test(l.href)).map((l) => `<a class="srcchip" href="${esc(l.href)}">${icon("link")}<span>${esc(l.label)}</span></a>`).join("")}</nav>` : ""}
          <em class="ask-sent">${t.sent?.length ? `Sent to answer: ${esc(t.sent.join(", "))}.` : "Nothing from your records was sent for this answer."}</em></div></li>`).join("");
    return `${head}
      <section class="card ask">
        ${chat.turns.length ? `<ol class="ask-log">${turns}</ol>` : `<div class="ask-start"><p>Try:</p><div class="ask-try">${["What needs my attention today?", "What do I still need to do before my trip?", "Who owes me money?", "How has my spending changed this month?", "Which goals are behind?", "Where could I save time next week?"].map((q) => `<button type="button" class="srcchip" data-act="ask-try" data-q="${esc(q)}">${esc(q)}</button>`).join("")}</div></div>`}
        ${chat.busy ? `<p class="ask-busy">${icon("spark")} Thinking…</p>` : ""}
        ${chat.error ? `<p class="ix-err">${esc(chat.error)}</p>` : ""}
        <form class="ask-in" data-form="ask"><span class="inp"><input name="q" placeholder="Ask about your tasks, calendar, money, trips…" autocomplete="off" maxlength="1000"${chat.busy ? " disabled" : ""}></span><button type="submit" class="btn primary"${chat.busy ? " disabled" : ""}>${icon("send")}<span>Ask</span></button></form>
        ${chat.turns.length ? `<button type="button" class="linkbtn ask-clear" data-act="ask-clear">Start over</button>` : ""}
      </section>
      ${settingsCard(hq, false)}
      ${sentLog()}`;
  },
  mount: (view, ctx) => { if (ctx?.state?.explore) return; loadUsage(); if (!chat.busy) view.querySelector('.ask-in input')?.focus({ preventScroll: true }); const log = view.querySelector(".ask-log"); if (log) log.lastElementChild?.scrollIntoView({ block: "nearest" }); },
};
R.forms["ask-set"] = (f) => {
  const hq = hqOf(H.state());
  const allow = Object.fromEntries(CATS.filter(([k]) => f.elements[`c_${k}`]?.checked).map(([k]) => [k, true]));
  const n = (k, d) => (f.elements[k] ? Number(f.elements[k].value) || d : d);
  saveHQ({ ...hq, ai: { ...hq.ai, on: f.elements.on.checked, allow, ...(f.elements.model ? { model: f.elements.model.value } : {}), log: f.elements.log ? f.elements.log.checked : hq.ai.log,
    limits: { daily: n("daily", hq.ai.limits.daily), monthlyTokens: n("monthly", hq.ai.limits.monthlyTokens), steps: n("steps", hq.ai.limits.steps), maxTokens: n("maxTokens", hq.ai.limits.maxTokens) } } });
  H.toast(f.elements.on.checked ? "Saved. Ash only sees what's ticked." : "Ash is off: nothing is sent.");
};
function send(q) {
  if (!q || chat.busy) return;
  chat.turns.push({ role: "user", text: q });
  chat.busy = true; chat.error = null; H.render();
  H.api.ask(chat.turns.map((t) => ({ role: t.role, text: t.text }))).then((r) => {
    chat.turns.push({ role: "assistant", text: r.answer || "I couldn't find an answer.", proposals: r.proposals || [], sent: r.sent || [], links: Array.isArray(r.links) ? r.links.slice(0, 8) : [] });
    meta.log = null; loadUsage(true);
  }).catch((e) => { chat.error = e.message; chat.turns.pop(); }).finally(() => { chat.busy = false; if (H.ctx().page === "ask") H.render(); });
}
R.forms.ask = (f) => { const q = f.elements.q.value.trim(); f.elements.q.value = ""; send(q); };
R.acts["ask-try"] = (el) => { send(el.dataset.q); return false; };
R.acts["ask-clear"] = () => { chat.turns = []; chat.error = null; H.render(); return false; };
R.acts["ask-prop"] = (el) => {
  const t = chat.turns[Number(el.dataset.t)], p = t?.proposals?.[Number(el.dataset.p)];
  if (!p) return false;
  // a proposal opens the ordinary form, filled in: you still choose to save it
  if (p.type === "event") H.runAct("hq-new", { kind: "event", preset: JSON.stringify({ title: p.title, start: p.date, startTime: p.start || "09:00", endTime: p.end || "10:00" }) });
  else H.runAct("hq-new", { kind: "task", preset: JSON.stringify({ title: p.title, due: p.due || undefined }) });
  return false;
};
