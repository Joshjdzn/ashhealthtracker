/* Ask Ash (#/ask): questions about your own records, answered by Claude
   with read-only tools (server/assistant.mjs). Off until you turn it on;
   it sees only the categories you tick; every answer lists what was sent.
   Anything it suggests is a button you may press. The conversation lives
   in this page only. */
import { esc, icon, header, empty } from "./kit.js";
import { R, H, saveHQ } from "./registry.js";
import { hqOf } from "./records.js";

// the same list the server uses (server/assistant.mjs AI_CATS), with what each sends
const CATS = [
  ["time", "Tasks and calendar", "Task titles, due dates and status; event titles, times and places."],
  ["goals", "Goals and habits", "Goal titles, status and target dates; habit names."],
  ["lifestyle", "Home, supplies, renewals and purchases", "Titles, due dates and status."],
  ["travel", "Trips", "Trip names, dates, reservations' titles and times."],
  ["finance", "Money", "Monthly totals by category, bill names and amounts. Never account numbers."],
  ["mail", "Email", "Only the subject, sender, date and short preview of matching email, marked as untrusted."],
];
const chat = { turns: [], busy: false, error: null };

function settingsCard(hq, open) {
  const ai = hq.ai;
  return `<details class="card ask-set"${open ? " open" : ""}><summary><b>${ai.on ? "What Ash may see" : "Turn Ash on"}</b><span>${ai.on ? `${CATS.filter(([k]) => ai.allow[k]).length} of ${CATS.length} categories` : "Off: nothing is sent anywhere"}</span></summary>
    <form data-form="ask-set" class="ask-form">
      <label class="hq-check gcp-send"><input type="checkbox" name="on"${ai.on ? " checked" : ""}> <span><b>Let Ash answer questions with Claude</b><em>Questions, and the parts of your records needed to answer them, are sent to Anthropic's API with the key in Settings → Food lookup. How Anthropic handles API data is in its commercial terms. Turn it off any time.</em></span></label>
      <p class="hs-l">Ash may see</p>
      <div class="ask-cats">${CATS.map(([k, l, d]) => `<label class="hq-check"><input type="checkbox" name="c_${k}"${ai.allow[k] ? " checked" : ""}> <span><b>${esc(l)}</b><em>${esc(d)}</em></span></label>`).join("")}</div>
      <p class="hint small">${icon("lock")} Never sent: journal entries, health logs, document files, and anything marked private. Ash can read and suggest; it can't change, send, delete or pay for anything.</p>
      <div class="formfoot"><button type="submit" class="btn primary">Save</button></div>
    </form>
  </details>`;
}

R.pages.ask = {
  title: "Ask Ash",
  render: (ctx) => {
    const hq = hqOf(ctx.state);
    const head = header(ctx, { title: "Ask Ash", sub: "Questions about your own days, plans and records. Ash reads only what you allow, and never acts for you." });
    if (!hq.ai.on) return `${head}<section class="card">${empty({ ico: "spark", title: "Ash is off", text: "Turn it on below and choose what it may look at. Until then nothing is sent anywhere, and everything else in Ash HQ works the same." })}</section>${settingsCard(hq, true)}`;
    const turns = chat.turns.map((t, i) => t.role === "user" ? `<li class="ask-q"><p>${esc(t.text)}</p></li>`
      : `<li class="ask-a"><span class="ask-av">${icon("spark")}</span><div><p>${esc(t.text).replace(/\n/g, "<br>")}</p>
          ${t.proposals?.length ? `<div class="ask-props">${t.proposals.map((p, j) => `<button type="button" class="btn sm" data-act="ask-prop" data-t="${i}" data-p="${j}">${icon(p.type === "event" ? "calendar" : "plus")}<span>${p.type === "event" ? "Add event: " : "Add task: "}${esc(p.title)}${p.due ? ` (due ${esc(p.due)})` : p.date ? ` (${esc(p.date)}${p.start ? ` ${esc(p.start)}` : ""})` : ""}</span></button>`).join("")}</div>` : ""}
          <em class="ask-sent">${t.sent?.length ? `Sent to answer: ${esc(t.sent.join(", "))}.` : "Nothing from your records was sent for this answer."}</em></div></li>`).join("");
    return `${head}
      <section class="card ask">
        ${chat.turns.length ? `<ol class="ask-log">${turns}</ol>` : `<div class="ask-start"><p>Try:</p><div class="ask-try">${["What's due this week?", "When am I free on Thursday afternoon?", "What did I spend on dining out last month?", "Anything in my email I should reply to?"].map((q) => `<button type="button" class="srcchip" data-act="ask-try" data-q="${esc(q)}">${esc(q)}</button>`).join("")}</div></div>`}
        ${chat.busy ? `<p class="ask-busy">${icon("spark")} Thinking…</p>` : ""}
        ${chat.error ? `<p class="ix-err">${esc(chat.error)}</p>` : ""}
        <form class="ask-in" data-form="ask"><span class="inp"><input name="q" placeholder="Ask about your tasks, calendar, money, trips…" autocomplete="off" maxlength="1000"${chat.busy ? " disabled" : ""}></span><button type="submit" class="btn primary"${chat.busy ? " disabled" : ""}>${icon("send")}<span>Ask</span></button></form>
        ${chat.turns.length ? `<button type="button" class="linkbtn ask-clear" data-act="ask-clear">Start over</button>` : ""}
      </section>
      ${settingsCard(hq, false)}`;
  },
  mount: (view) => { if (!chat.busy) view.querySelector('.ask-in input')?.focus({ preventScroll: true }); const log = view.querySelector(".ask-log"); if (log) log.lastElementChild?.scrollIntoView({ block: "nearest" }); },
};
R.forms["ask-set"] = (f) => {
  const hq = hqOf(H.state());
  const allow = Object.fromEntries(CATS.filter(([k]) => f.elements[`c_${k}`]?.checked).map(([k]) => [k, true]));
  saveHQ({ ...hq, ai: { ...hq.ai, on: f.elements.on.checked, allow } });
  H.toast(f.elements.on.checked ? "Saved. Ash only sees what's ticked." : "Ash is off: nothing is sent.");
};
function send(q) {
  if (!q || chat.busy) return;
  chat.turns.push({ role: "user", text: q });
  chat.busy = true; chat.error = null; H.render();
  H.api.ask(chat.turns.map((t) => ({ role: t.role, text: t.text }))).then((r) => {
    chat.turns.push({ role: "assistant", text: r.answer || "I couldn't find an answer.", proposals: r.proposals || [], sent: r.sent || [] });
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
