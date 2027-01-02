/* Sprint 12: the document scanner. A photo (or text you paste) is read on this device (js/hq/ocr.js), what it is
   and what it says are worked out here (js/hq/docextract.js), and you correct it before anything is saved: a receipt
   becomes an expense, an order a purchase, a booking a reservation on a trip, anything else a capture. The image is
   never uploaded or kept; only the fields you save reach the server. Opened from Quick add (⌘K "scan"), Captures,
   Money and Travel. */
import { esc, icon, plural } from "./kit.js";
import { R, H, list, saveRecord } from "./registry.js";
import { hqOf } from "./records.js";
import { extract, toRecord } from "./docextract.js";

const S = { step: "pick", img: null, text: "", res: null, progress: 0, status: "", error: "", type: null };
const reset = () => { if (S.img) URL.revokeObjectURL(S.img); Object.assign(S, { step: "pick", img: null, text: "", res: null, progress: 0, status: "", error: "", type: null }); };
const TYPES = [["receipt", "Receipt"], ["purchase", "Order"], ["travel", "Booking"], ["document", "Other"]];
const LABEL = { merchant: "Merchant", date: "Date", total: "Total", tax: "Tax", currency: "Currency", orderId: "Order number", deliveryDate: "Delivery", item: "Item", confirmation: "Reference", flights: "Flights", route: "Route", start: "From", end: "To", time: "Time", provider: "Provider", travelType: "Type" };
const ORDER = { receipt: ["merchant", "date", "total", "tax", "currency"], purchase: ["item", "merchant", "date", "total", "currency", "orderId", "deliveryDate"], travel: ["travelType", "provider", "confirmation", "start", "end", "time", "flights", "route", "total", "currency"], document: ["merchant", "date", "total", "currency"] };
const INPUT = { date: "date", deliveryDate: "date", start: "date", end: "date", total: "number", tax: "number", time: "time" };

function reread() {
  const st = H.state(), hq = hqOf(st);
  S.res = extract(S.text, { currency: hq.wealth?.currency || "USD", order: hq.locale?.dateOrder === "dmy" ? "dmy" : "mdy", today: H.ctx().today, type: S.type });
}

function reviewBody(ctx) {
  const r = S.res, type = r.type;
  const trips = list(ctx.state, "trip").filter((t) => !t.archived && (t.end || t.start || "") >= ctx.today).sort((a, b) => String(a.start).localeCompare(String(b.start)));
  const row = (k) => {
    const f = r.fields[k];
    const v = f ? (Array.isArray(f.value) ? f.value.join(", ") : f.value) : "";
    const conf = f?.confidence || "none";
    return `<label class="sc-f c-${conf}"><span>${esc(LABEL[k] || k)}${f ? `<i class="sc-c" title="${esc(`Read from: ${f.from}`)}">${conf === "high" ? "read" : conf === "medium" ? "likely" : "check"}</i>` : `<i class="sc-c">not found</i>`}</span><input name="f.${k}" ${INPUT[k] === "number" ? 'type="number" step="0.01" inputmode="decimal"' : `type="${INPUT[k] || "text"}"`} value="${esc(v)}"${k === "currency" ? ' maxlength="3"' : ""}>${f?.note ? `<small class="sc-note">${esc(f.note)}</small>` : ""}</label>`;
  };
  const actions = {
    receipt: [["txn", "Save as an expense", "wallet"], ["capture", "Keep as a capture", "inbox"]],
    purchase: [["purchase", "Save the purchase", "bag"], ["txn", "Save as an expense", "wallet"]],
    travel: [["reservation", "Add to a trip", "plane"], ["capture", "Keep as a capture", "inbox"]],
    document: [["capture", "Keep as a capture", "inbox"], ["txn", "Save as an expense", "wallet"]],
  }[type];
  return `<form data-form="scan-save" class="sc-review">
    <div class="sc-types" role="radiogroup" aria-label="What this is">${TYPES.map(([id, l]) => `<button type="button" role="radio" aria-checked="${id === type}" class="${id === type ? "on" : ""}" data-act="scan-type" data-t="${id}">${esc(l)}</button>`).join("")}</div>
    <p class="hint small">${r.detected === type ? `Looks like ${esc({ receipt: "a receipt", purchase: "an order", travel: "a booking", document: "a document" }[type])}: ${esc(r.why.charAt(0).toLowerCase() + r.why.slice(1))}.` : "You chose the type, so the fields were read again for it."} Check anything marked <i class="sc-c">check</i>.</p>
    <div class="sc-grid">${ORDER[type].map(row).join("")}</div>
    ${r.items.length ? `<details class="eco-d"><summary>${plural(r.items.length, "line")} · ${esc((Math.round(r.items.reduce((a, x) => a + x.amount, 0) * 100) / 100).toFixed(2))}</summary><ul class="sc-items">${r.items.map((x) => `<li><span>${esc(x.label)}</span><b>${esc(x.amount.toFixed(2))}</b></li>`).join("")}</ul></details>` : ""}
    ${type === "travel" ? `<label class="sc-f"><span>Trip</span><select name="tripId">${trips.length ? trips.map((t) => `<option value="${esc(t.id)}">${esc(t.name || t.destination || "Trip")}${t.start ? ` · ${esc(t.start)}` : ""}</option>`).join("") : `<option value="">No upcoming trip: add one first</option>`}</select></label>` : ""}
    <details class="eco-d"><summary>The text it read</summary><textarea name="text" rows="6" class="sc-text" aria-label="Recognised text">${esc(S.text)}</textarea><button type="button" class="btn xs ghost" data-act="scan-reread">Read the fields again</button></details>
    <input type="hidden" name="as" value="${actions[0][0]}">
    <div class="formfoot sc-acts">${actions.map(([k, l, ic], i) => `<button type="button" class="btn ${i ? "ghost" : "primary"}" data-act="scan-save-as" data-as="${k}"${k === "reservation" && !trips.length ? " disabled" : ""}>${icon(ic)}<span>${esc(l)}</span></button>`).join("")}<button type="button" class="btn ghost" data-act="scan-again">Scan another</button></div>
  </form>`;
}

R.panels.scan = (ctx) => `<div class="qk scan-qk">
  <header><div><div class="eyebrow">Read on this device</div><h2>Scan a document</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
  ${S.step === "pick" ? `<div class="sc-pick">
      <label class="sc-drop"><input type="file" accept="image/*" capture="environment" data-act-change="scan-file" aria-label="Take a photo or choose an image">${icon("camera")}<b>Take a photo or choose an image</b><small>A receipt, an order confirmation, a boarding pass or booking, a screenshot.</small></label>
      <form data-form="scan-text" class="sc-paste"><label><span>Or paste the text</span><textarea name="text" rows="4" placeholder="Paste from an email or a PDF…"></textarea></label><button class="btn sm">Read it</button></form>
      <p class="hint small">${icon("lock")} Recognised here, in this browser: the image isn't uploaded or kept. Nothing is saved until you choose to.</p></div>`
  : S.step === "reading" ? `<div class="sc-reading" aria-live="polite">${S.img ? `<img src="${esc(S.img)}" alt="The image being read" class="sc-img">` : ""}<div class="sc-bar"><span style="--p:${Math.round(S.progress * 100)}%"></span></div><p class="hint small">${esc(S.status || "Starting…")}</p></div>`
  : S.step === "error" ? `<div class="sc-reading"><p class="ix-err">${esc(S.error)}</p><button type="button" class="btn" data-act="scan-again">Try again</button></div>`
  : `${S.img ? `<img src="${esc(S.img)}" alt="The scanned image" class="sc-img sm">` : ""}${reviewBody(ctx)}`}
</div>`;

const refresh = () => H.refreshPanel?.();
const STATUS = { "loading tesseract core": "Loading the text reader (first time only)", "initializing tesseract": "Starting the text reader", "loading language traineddata": "Loading English", "initializing api": "Getting ready", "recognizing text": "Reading the text" };
R.acts["scan-open"] = () => { reset(); H.openPanel({ kind: "scan" }); return false; };
R.acts["scan-again"] = () => { reset(); refresh(); return false; };
R.acts["scan-file"] = (el) => {
  const file = el.files?.[0];
  if (!file) return false;
  if (!/^image\//.test(file.type)) { H.toast("Choose an image (a PDF's text can be pasted instead)"); return false; }
  S.img = URL.createObjectURL(file); S.step = "reading"; S.progress = 0; S.status = ""; refresh();
  import("./ocr.js").then(({ readImage }) => readImage(file, (m) => { S.status = STATUS[m.status] || m.status; S.progress = m.status === "recognizing text" ? 0.3 + 0.7 * (m.progress || 0) : Math.min(0.3, (m.progress || 0) * 0.3); if (S.step === "reading") refresh(); }))
    .then(({ text }) => { if (!text.trim()) { S.step = "error"; S.error = "No text could be read. Try a sharper photo with the whole document in view, or paste the text."; } else { S.text = text; S.type = null; reread(); S.step = "review"; } refresh(); })
    .catch((e) => { S.step = "error"; S.error = `The text reader didn't work here (${e.message}). You can paste the text instead.`; refresh(); });
  return false;
};
R.forms["scan-text"] = (f) => { const t = f.elements.text.value; if (!t.trim()) return false; S.text = t; S.type = null; reread(); S.step = "review"; refresh(); return false; };
R.acts["scan-type"] = (el) => { S.type = el.dataset.t; const box = document.querySelector(".sc-text"); if (box) S.text = box.value; reread(); refresh(); return false; };
R.acts["scan-reread"] = () => { const box = document.querySelector(".sc-text"); if (box) S.text = box.value; S.type = S.res?.type || null; reread(); refresh(); return false; };
R.acts["scan-save-as"] = (el) => { const f = el.closest("form"); if (f) saveScan(f, el.dataset.as); return false; };
R.forms["scan-save"] = (f) => saveScan(f, f.elements.as?.value || "capture"); // Enter: the first action
function saveScan(f, as) {
  const fields = {};
  for (const k of Object.keys(LABEL)) { const el = f.elements[`f.${k}`]; if (!el) continue; const v = el.value.trim(); if (!v) continue; fields[k] = { value: INPUT[k] === "number" ? Number(v) : k === "flights" ? v.split(/\s*,\s*/) : k === "currency" ? v.toUpperCase() : v }; }
  if ((as === "txn" || as === "purchase") && !(fields.total?.value > 0)) { H.toast("Add the total first (it's never guessed)"); return false; }
  if (as === "txn" && !fields.date) { H.toast("Add the date first"); return false; }
  const rec = toRecord(as, fields, { tripId: f.elements.tripId?.value || null, note: "From a scanned document" });
  const kind = as === "capture" ? "capture" : as;
  const saved = saveRecord(kind, rec);
  if (!saved) return false;
  H.closePanel?.();
  H.toast({ txn: "Expense saved", purchase: "Purchase saved", reservation: "Added to the trip", capture: "Kept in Captures" }[as]);
  reset();
  return false;
}
R.quick.push({ id: "scan", label: "Scan a receipt or booking", icon: "camera", dept: "overview", act: "scan-open", words: "scan receipt photo ocr document invoice order booking boarding pass screenshot" });
