/* ──────────────────────────────────────────────────────────────────────────
   Quick capture and the Captures list (#/capture).

   Type anything — "Dinner Friday 7pm", "buy oat milk", "renew passport",
   "what if we moved gym days" — without deciding where it goes. As you
   type, Ash HQ shows where it would file it and why (nlparse.js, no AI).
   Enter keeps it in Captures with that suggestion; "File now" puts it
   straight where it belongs. Anything ambiguous (an event without a clear
   time, a goal) opens its form so you confirm it first. Nothing here acts
   outside Ash HQ: an event filed from a capture is a local calendar event.

   Business tasks stay in Specular HQ: captures are personal.
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, header, empty, plural, shortDate, timeText, relDays, WD } from "./kit.js";
import { parseKey } from "./recur.js";
import { CAPQ_KEY, enqueue, dequeue, markFailed, pending, prune, captureStates } from "./capq.js";
import { R, H, list, byId, saveRecord, patchRecord, deleteRecord } from "./registry.js";
import { newId } from "./records.js";
import { classifyCapture, eventFromParse, parseEvent, CAPTURE_KINDS } from "./nlparse.js";
import { frame } from "./widgets.js";
import { planFor } from "./capturereview.js";

/** "today", "tomorrow", else "Fri Jan 1". */
const dayWord = (k, today) => { const r = relDays(k, today); return /^(today|tomorrow|yesterday)$/i.test(r) ? r : `${WD[parseKey(k).getDay()]} ${shortDate(k)}`; };
/** What the suggestion says, in a few words: "Fri Jan 1 · 7–8 PM", "due tomorrow". */
function detail(c, today) {
  const f = c.fields;
  if (c.kind === "event") return [f.start ? dayWord(f.start, today) : "", f.allDay ? "all day" : f.startTime ? `${timeText(f.startTime)}–${timeText(f.endTime)}` : "", f.recur ? "repeats" : ""].filter(Boolean).join(" · ");
  if (c.kind === "task" && f.due) return `due ${dayWord(f.due, today)}${f.dueTime ? ` at ${timeText(f.dueTime)}` : ""}`;
  return "";
}

/** The capture box (overview hero, the Captures page, Quick add). */
export function captureBox(ctx, { id = "cap", compact = false } = {}) {
  return `<form class="cap${compact ? " compact" : ""}" data-form="cap-add" id="${id}" autocomplete="off">
    <span class="cap-ico">${icon("capture")}</span>
    <input name="t" maxlength="2000" placeholder="Capture anything: “Dinner Friday 7pm”, “buy oat milk”, an idea…" aria-label="Capture" data-cap-input enterkeyhint="done">
    <button type="button" class="cap-mic" data-act="cap-mic" aria-label="Dictate" title="Dictate (your browser's speech service)" hidden>${icon("mic")}</button>
    <button type="submit" class="btn">Keep</button>
    <div class="cap-live" data-cap-live role="status" aria-live="polite" hidden><i></i><span>Listening… speak now</span><button type="button" class="btn sm ghost" data-act="cap-mic-stop">Stop</button></div>
    <div class="cap-pre" data-cap-preview aria-live="polite" hidden></div>
  </form>`;
}

/** The live suggestion under the box, updated as you type (no redraw). */
function preview(form, today) {
  const input = form.querySelector("[data-cap-input]"), out = form.querySelector("[data-cap-preview]");
  const text = input.value.trim();
  if (!text) { out.hidden = true; out.innerHTML = ""; return; }
  const c = classifyCapture(text, today);
  const k = CAPTURE_KINDS[c.kind];
  const d = detail(c, today);
  const amb = c.fields.ambiguous?.length ? `<em class="cap-amb">${icon("alert")}${esc(c.fields.ambiguous.join("; "))}</em>` : "";
  out.hidden = false;
  // Capture 2.0: a line that reads as several things (a dinner with people and a price, a call, a birthday) is reviewed as a set
  const plan = planFor(text);
  if (plan.items.length) {
    const kinds = [...new Set(plan.items.filter((x) => x.on).map((x) => ({ restaurant: "a visit", interaction: "People", txn: "a charge", expense: "trip spending", experience: "a memory", person: "a person" }[x.kind])))];
    out.innerHTML = `<span class="cap-k" style="--acc:var(--a-people)">${icon("layers")}<b>${plural(plan.items.length, "thing")} to review</b>${kinds.length ? `<span>${esc(kinds.join(", "))}</span>` : ""}</span>
      <span class="cap-why">Read from your words and your records</span>
      <button type="button" class="btn sm primary" data-act="cap-review">Review</button>`;
    return;
  }
  out.innerHTML = `<span class="cap-k" style="--acc:var(--a-${k.dept})">${icon(k.ico)}<b>${esc(k.label)}</b>${d ? `<span>${esc(d)}</span>` : ""}</span>
    <span class="cap-why">${esc(c.why)}</span>${amb}
    <button type="button" class="btn sm primary" data-act="cap-now">${c.kind === "event" && (c.fields.ambiguous?.length) || c.kind === "goal" ? "Review & file" : "File now"}</button>`;
}

/**
 * Put a capture where it belongs. Events with anything unsure, and goals, open their form
 * prefilled (you confirm); the rest are saved straight away. Returns false when a form opened.
 */
export function fileAs(kind, text, today, captureId = null) {
  const c = classifyCapture(text, today);
  const f = kind === c.kind ? c.fields : classifyCapture(`${kindPrefix(kind)}: ${text}`, today).fields;
  const done = (k, id, msg) => { if (captureId) patchRecord("capture", captureId, { status: "filed", filedKind: k, filedId: id || undefined, filedAt: today }); H.toast(msg); };
  const openForm = (rk, preset) => { if (captureId) patchRecord("capture", captureId, { status: "filed", filedKind: kind, filedAt: today }); H.runAct("hq-new", { kind: rk, preset: JSON.stringify(preset) }); return false; };
  switch (kind) {
    case "event": {
      const p = parseEvent(text, today);
      const rec = eventFromParse(p);
      if (p.ambiguous.length) return openForm("event", rec);
      saveRecord("event", rec, { silent: true });
      done("event", null, `Added to your calendar: ${rec.title}, ${relDays(rec.start, today)}${rec.startTime ? ` at ${timeText(rec.startTime)}` : ""}`);
      return true;
    }
    case "goal": return openForm("goal", { title: f.title.replace(/^(i want to|i'd like to|aim to)\s+/i, (m) => "").replace(/^./, (x) => x.toUpperCase()), status: "planned", measure: "milestones", start: today });
    case "task": case "admin": case "idea":
      saveRecord("task", { title: f.title, status: "open", type: kind === "idea" ? "idea" : "task", due: f.due, dueTime: f.dueTime, category: kind === "admin" ? "admin" : undefined }, { silent: true });
      done(kind, null, kind === "idea" ? "Kept as an idea in Tasks" : `Added to Tasks${f.due ? `, due ${relDays(f.due, today)}` : ""}`);
      return true;
    case "shopping":
      saveRecord("supply", { name: f.title.replace(/^./, (x) => x.toUpperCase()), onList: true, status: "out" }, { silent: true });
      done("shopping", null, "On the shopping list");
      return true;
    case "journal":
      saveRecord("journal", { date: today, mode: "free", body: text }, { silent: true });
      done("journal", null, "Saved to today's journal");
      return true;
    case "trip":
      saveRecord("trip", { name: text.replace(/^(trip to|travel to|visit)\s+/i, "").replace(/^./, (x) => x.toUpperCase()), status: "idea" }, { silent: true });
      done("trip", null, "Kept as a travel idea");
      return true;
    case "note": default:
      saveRecord("note", { title: text.length > 80 ? `${text.slice(0, 77)}…` : text, body: text, kind: "note" }, { silent: true });
      done("note", null, "Kept as a note");
      return true;
  }
}
const kindPrefix = (k) => ({ event: "e", task: "t", shopping: "s", note: "n", idea: "i", goal: "g", journal: "j", trip: "trip", admin: "a" }[k] || "n");

/* ── the Captures page ─────────────────────────────────────────────────── */

R.pages.capture = {
  title: "Captures",
  render: (ctx) => {
    const all = list(ctx.state, "capture");
    const inbox = all.filter((c) => c.status === "inbox").sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
    const done = all.filter((c) => c.status !== "inbox").sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || ""))).slice(0, 20);
    const rows = inbox.map((c) => {
      const s = classifyCapture(c.text, ctx.today);
      const k = CAPTURE_KINDS[s.kind];
      const d = detail(s, ctx.today);
      const many = planFor(c.text, ctx.state, ctx.today).items.length;
      return `<li class="card cap-row" id="cap-${esc(c.id)}">
        <p class="cap-t">${esc(c.text)}</p>
        <div class="cap-s"><span class="cap-k" style="--acc:var(--a-${k.dept})">${icon(k.ico)}<b>${esc(k.label)}</b>${d ? `<span>${esc(d)}</span>` : ""}</span><span class="cap-why">${esc(s.why)}</span></div>
        <div class="cap-a">
          ${many ? `<button type="button" class="btn sm primary" data-act="cap-review" data-id="${esc(c.id)}">${icon("layers")}<span>Review as several</span></button>` : ""}
          <button type="button" class="btn sm${many ? "" : " primary"}" data-act="cap-file" data-id="${esc(c.id)}" data-k="${s.kind}">File as ${esc(k.label.toLowerCase())}</button>
          <label class="cap-other"><span class="sr-only">File as something else</span><select data-cap-other="${esc(c.id)}"><option value="">Something else…</option>${Object.entries(CAPTURE_KINDS).filter(([id]) => id !== s.kind).map(([id, x]) => `<option value="${id}">${esc(x.label)}</option>`).join("")}</select></label>
          <button type="button" class="btn sm ghost" data-act="cap-dismiss" data-id="${esc(c.id)}">Dismiss</button>
          <span class="cap-when">${c.createdAt ? esc(shortDate(c.createdAt.slice(0, 10))) : ""}</span>
        </div>
      </li>`;
    }).join("");
    return `${header(ctx, { title: "Captures", sub: "Things you jotted down without deciding where they go. Each has a suggestion; file it, pick another place, or let it go.", actions: `<button type="button" class="btn" data-act="scan-open">${icon("camera")}<span>Scan a document</span></button>` })}
      <section class="card cap-hero">${captureBox(ctx, { id: "cap-page" })}<p class="hint small">Prefixes skip the guess: <b>e:</b> event, <b>t:</b> task, <b>s:</b> shopping, <b>n:</b> note, <b>i:</b> idea, <b>g:</b> goal, <b>j:</b> journal, <b>trip:</b> travel, <b>a:</b> admin. Suggestions come from the words, not from AI.</p></section>
      ${(() => { const cs = captureStates(all, { queue: readQ(), tasks: list(ctx.state, "task"), ambiguous: (c) => !!classifyCapture(c.text, ctx.today).fields?.ambiguous?.length });
        const chips = [["unprocessed", "To sort"], ["correction", "Needs a look"], ["duplicates", "Possible duplicates"], ["waiting", "Waiting to send"], ["failed", "Couldn't save"], ["completed", "Filed"], ["archived", "Dismissed"]].filter(([k2]) => cs[k2].length);
        return chips.length ? `<div class="cap-states" role="list" aria-label="Capture inbox">${chips.map(([k2, l]) => `<span role="listitem" class="cap-st s-${k2}"><b>${cs[k2].length}</b>${esc(l)}</span>`).join("")}</div>${cs.waiting.length || cs.failed.length ? `<p class="hint small">${icon("cloud")} ${cs.waiting.length ? `${plural(cs.waiting.length, "capture")} kept in this browser, sent when the connection is back. ` : ""}${cs.failed.length ? `${plural(cs.failed.length, "capture")} the server refused: ${cs.failed.map((x) => `“${esc(x.text.slice(0, 40))}”`).join(", ")}. <button type="button" class="linkish" data-act="cap-retry">Try again</button>` : ""}</p>` : ""}` : ""; })()}
      ${inbox.length ? `<ul class="cap-list">${rows}</ul>` : `<section class="card">${empty({ ico: "capture", title: "Nothing waiting", text: "Captures you keep for later collect here with a suggestion each." })}</section>`}
      ${done.length ? `<details class="card cap-done"><summary>Recently filed or dismissed (${done.length})</summary><ul>${done.map((c) => `<li><span>${esc(c.text)}</span><em>${c.status === "filed" ? (c.filedKind === "several" ? "filed as several linked records" : `filed as ${esc(CAPTURE_KINDS[c.filedKind]?.label.toLowerCase() || c.filedKind)}`) : "dismissed"}</em><button type="button" class="linkbtn" data-act="cap-restore" data-id="${esc(c.id)}">Back to Captures</button></li>`).join("")}</ul></details>` : ""}`;
  },
  mount: (view) => {
    mountCapture(view);
    view.querySelectorAll("[data-cap-other]").forEach((sel) => sel.addEventListener("change", () => {
      const c = byId(H.state(), "capture", sel.dataset.capOther);
      if (c && sel.value) fileAs(sel.value, c.text, H.ctx().today, c.id);
    }));
  },
};

/* ── wiring: the live preview, keep, file now ──────────────────────────── */

/** Live suggestions for every capture box on the page (and in Quick add). */
export function mountCapture(root) {
  root.querySelectorAll("form[data-form='cap-add']").forEach((form) => {
    if (form.dataset.wired) return;
    form.dataset.wired = "1";
    form.querySelector("[data-cap-input]").addEventListener("input", () => preview(form, H.ctx().today));
    // Sprint 11 §26: dictation only where the browser offers it; never continuous, always shown while listening
    if (typeof window !== "undefined" && (window.SpeechRecognition || window.webkitSpeechRecognition)) form.querySelector("[data-act='cap-mic']")?.removeAttribute("hidden");
  });
  flushQueue();
}

/* ── Sprint 11 §25: the durable capture queue (this browser), sent when the server is reachable ── */
const readQ = () => { try { return JSON.parse(localStorage.getItem(CAPQ_KEY) || "[]"); } catch { return []; } };
const writeQ = (q) => { try { localStorage.setItem(CAPQ_KEY, JSON.stringify(q)); } catch { /* storage blocked: the normal save still runs */ } };
export const captureQueue = () => readQ();
const sending = new Set();
function sendCapture(item) {
  if (sending.has(item.id)) return;
  sending.add(item.id);
  saveRecord("capture", { id: item.id, text: item.text, suggested: item.suggested, status: "inbox" }, { silent: true, quiet: true, onSaved: (r) => {
    sending.delete(item.id);
    if (r === "saved" || r === "sample") writeQ(dequeue(readQ(), item.id));
    else if (r === "failed") writeQ(markFailed(readQ(), item.id));
    H.render();
  } });
}
function flushQueue() {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return;
  const have = new Set(list(H.state(), "capture").map((c) => c.id));
  const q = readQ();
  writeQ(prune(q, have));
  for (const item of pending(q, have)) sendCapture(item);
}
if (typeof window !== "undefined") window.addEventListener("online", () => setTimeout(flushQueue, 1500));
R.forms["cap-add"] = (f) => {
  const text = f.elements.t.value.trim();
  if (!text) return;
  const c = classifyCapture(text, H.ctx().today);
  const item = { id: newId("ca"), text, suggested: c.kind }; // in sample mode the save itself turns it into a sample record
  if (!H.state().explore) writeQ(enqueue(readQ(), item)); // kept in this browser until the server has it
  sendCapture(item);
  H.render();
  f.reset();
  f.querySelector("[data-cap-preview]").hidden = true;
  H.toast(`Kept in Captures, suggested: ${CAPTURE_KINDS[c.kind].label.toLowerCase()}`);
};
R.acts["cap-now"] = (el) => {
  const f = el.closest("form");
  const text = f?.elements.t.value.trim();
  if (!text) return false;
  const c = classifyCapture(text, H.ctx().today);
  fileAs(c.kind, text, H.ctx().today);
  f.reset();
  f.querySelector("[data-cap-preview]").hidden = true;
  document.getElementById("quickdlg")?.open && document.getElementById("quickdlg").close();
  return false;
};
R.acts["cap-file"] = (el) => { const c = byId(H.state(), "capture", el.dataset.id); if (c) fileAs(el.dataset.k, c.text, H.ctx().today, c.id); return false; };
R.acts["cap-dismiss"] = (el) => { patchRecord("capture", el.dataset.id, { status: "dismissed" }); return false; };
R.acts["cap-restore"] = (el) => { patchRecord("capture", el.dataset.id, { status: "inbox", filedKind: undefined, filedId: undefined, filedAt: undefined }); return false; };

R.counts.capnav = (ctx) => { const n = list(ctx.state, "capture").filter((c) => c.status === "inbox").length; return n ? String(n) : ""; };

/* the command-center widget: the box, and what's waiting */
R.widgets.capture = {
  label: "Quick capture", dept: "overview", ico: "capture", sizes: [2, 3, 4],
  render: (ctx, w) => {
    const waiting = list(ctx.state, "capture").filter((c) => c.status === "inbox");
    const body = `${captureBox(ctx, { id: "cap-w", compact: true })}${waiting.length ? `<p class="w-line"><a href="#/capture">${plural(waiting.length, "capture")} waiting to be filed</a></p>` : ""}`;
    return frame("capture", w, { label: "Quick capture", ico: "capture", href: "#/capture", body });
  },
};

/* ── Sprint 11 §26: dictation with the browser's own speech recognition (no paid provider, no continuous listening) ── */
const MIC_OK = "ash.mic.ok";
let rec = null, recTimer = null;
function stopMic(form) {
  try { rec?.stop(); } catch { /* already stopped */ }
  rec = null; clearTimeout(recTimer);
  const live = (form || document).querySelector?.("[data-cap-live]"); if (live) live.hidden = true;
  document.querySelectorAll(".cap-mic.on").forEach((b) => b.classList.remove("on"));
}
R.acts["cap-mic"] = (el) => {
  const form = el.closest("form"); const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR || !form) return false;
  if (rec) { stopMic(form); return false; }
  let ok = false; try { ok = localStorage.getItem(MIC_OK) === "1"; } catch { /* ask again */ }
  if (!ok) {
    if (!confirm("Dictate with your browser's speech recognition?\n\nYour browser asks to use the microphone, and it listens only until you stop talking (about 20 seconds at most). In some browsers the audio is processed by the browser maker's speech service. Nothing is saved until you press Keep.")) return false;
    try { localStorage.setItem(MIC_OK, "1"); } catch { /* fine */ }
  }
  const input = form.querySelector("[data-cap-input]"), live = form.querySelector("[data-cap-live]");
  rec = new SR(); rec.lang = navigator.language || "en-US"; rec.interimResults = true; rec.continuous = false; rec.maxAlternatives = 1;
  const before = input.value ? `${input.value.trim()} ` : "";
  rec.onresult = (e) => { let t = ""; for (const r of e.results) t += r[0].transcript; input.value = (before + t).slice(0, 2000); preview(form, H.ctx().today); };
  rec.onerror = (e) => { stopMic(form); if (e.error === "not-allowed" || e.error === "service-not-allowed") H.toast("The microphone isn't allowed for this site. You can still type, or use your keyboard's dictation."); else if (e.error !== "aborted" && e.error !== "no-speech") H.toast("Dictation stopped. You can type instead."); };
  rec.onend = () => { stopMic(form); input.focus(); };
  try { rec.start(); } catch { stopMic(form); return false; }
  el.classList.add("on"); live.hidden = false;
  recTimer = setTimeout(() => stopMic(form), 20000);
  return false;
};
R.acts["cap-mic-stop"] = (el) => { stopMic(el.closest("form")); return false; };
R.acts["cap-retry"] = () => { writeQ(readQ().map((x) => ({ ...x, failed: false }))); flushQueue(); return false; };
