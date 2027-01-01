/* Ash HQ: your own fields (#/fields, Sprint 11 §21).
   Add fields to any kind of record (a seat preference on trips, a rating on
   restaurants, a warranty document on home items). They appear in that
   kind's editor (the generic form and the purpose-built ones alike) under
   "Your fields", are saved on the record itself (`x`), searched with it, and
   follow it into backups, exports, encryption and its privacy group.
   Definitions are checked (customfields.js); nothing a field holds is ever
   run as code. Deleting a field keeps its values unless you choose to clear
   them too. */
import { esc, icon, header, empty, money, plural } from "./kit.js";
import { R, H, list, byId, saveHQ, saveRecord } from "./registry.js";
import { hqOf, KINDS, KIND_IDS } from "./records.js";
import { FIELD_TYPES, MAX_FIELDS, NO_CUSTOM, keyFromLabel, readValues, displayValue, fieldUsage, clearPlan } from "./customfields.js";

const defsOf = (st, kind) => hqOf(st).fields?.[kind] || [];
const kinds = () => KIND_IDS.filter((k) => !NO_CUSTOM.includes(k)).sort((a, b) => KINDS[a].label.localeCompare(KINDS[b].label));
const titleOf = (r) => r?.title || r?.name || r?.item || r?.merchant || r?.test || r?.reason || "";

/* ── the block in editors ──────────────────────────────────────────────── */

function inputFor(d, v, st) {
  const n = `x.${d.key}`, id = `cf-${d.key}`;
  const lab = `<span class="kxf-l">${esc(d.label)}${d.help ? ` <em>${esc(d.help)}</em>` : ""}</span>`;
  switch (d.type) {
    case "boolean": return `<label class="hq-check yf-f"><input type="checkbox" name="${n}" value="true"${v === true ? " checked" : ""}> <span><b>${esc(d.label)}</b>${d.help ? `<em>${esc(d.help)}</em>` : ""}</span></label>`;
    case "select": return `<label class="kxf yf-f">${lab}<span class="kx-sv"><select name="${n}" id="${id}"><option value="">—</option>${d.options.map((o) => `<option${o === v ? " selected" : ""}>${esc(o)}</option>`).join("")}</select></span></label>`;
    case "multi": return `<fieldset class="kxf yf-f"><legend class="kxf-l">${esc(d.label)}</legend><div class="yf-opts">${d.options.map((o) => `<label class="kx-chip"><input type="checkbox" name="${n}" value="${esc(o)}" data-cf-multi${Array.isArray(v) && v.includes(o) ? " checked" : ""}> <span>${esc(o)}</span></label>`).join("")}</div></fieldset>`;
    case "rating": return `<fieldset class="kxf yf-f"><legend class="kxf-l">${esc(d.label)}</legend><div class="yf-rate" role="radiogroup">${[1, 2, 3, 4, 5].map((i) => `<label><input type="radio" name="${n}" value="${i}"${v === i ? " checked" : ""}><span aria-label="${i} of 5">${i <= (v || 0) ? "★" : "☆"}</span></label>`).join("")}<label class="yf-clear"><input type="radio" name="${n}" value=""${v == null ? " checked" : ""}><span>None</span></label></div></fieldset>`;
    case "ref": case "photo": case "doc": {
      const k = d.type === "ref" ? d.ref : "doc";
      const opts = k ? list(st, k).filter((r) => d.type !== "photo" || /^image\//.test(r.mime || "")).slice(0, 300) : [];
      const cur = v && typeof v === "object" ? `${v.k}:${v.id}` : "";
      return `<label class="kxf yf-f">${lab}<span class="kx-sv"><select name="${n}" id="${id}"><option value="">—</option>${opts.map((r) => `<option value="${esc(`${k}:${r.id}`)}"${cur === `${k}:${r.id}` ? " selected" : ""}>${esc(titleOf(r) || r.id)}</option>`).join("")}${cur && !opts.some((r) => `${k}:${r.id}` === cur) ? `<option value="${esc(cur)}" selected>A record that's gone</option>` : ""}</select></span>${!opts.length ? `<small class="hint">No ${esc(KINDS[k]?.label.toLowerCase() || "records")}${d.type === "photo" ? " with a photo" : ""} yet.</small>` : ""}</label>`;
    }
    default: {
      const t = { number: "number", currency: "number", date: "date", datetime: "datetime-local", url: "url" }[d.type] || "text";
      const extra = d.type === "currency" ? ` step="0.01" inputmode="decimal"` : d.type === "number" ? ` step="any" inputmode="decimal"` : d.type === "duration" ? ` placeholder="e.g. 1h 30m or 90"` : d.type === "url" ? ` inputmode="url" placeholder="https://…"` : "";
      const shown = d.type === "duration" && v != null ? (v >= 60 ? `${Math.floor(v / 60)}h ${v % 60}m` : `${v}m`) : v ?? "";
      return `<label class="kxf yf-f">${lab}<span class="kx-sv${d.type === "currency" ? " yf-cur" : ""}">${d.type === "currency" ? `<i>${esc(d.cur || "USD")}</i>` : ""}<input type="${t}" name="${n}" id="${id}" value="${esc(String(shown))}"${extra} maxlength="2000"></span></label>`;
    }
  }
}
export function customBlock(kind, rec, st) {
  const defs = defsOf(st, kind);
  if (!defs.length) return "";
  const x = rec?.x || {}, filled = defs.filter((d) => x[d.key] != null).length;
  return `<details class="yf-block" data-cf-kind="${esc(kind)}" data-cf-id="${esc(rec?.id && !rec._new ? rec.id : "")}"${filled ? " open" : ""}><summary>${icon("sliders")}<span>Your fields</span><em>${filled ? `${filled} of ${defs.length} filled` : `${defs.length} field${defs.length === 1 ? "" : "s"}`}</em></summary>
    <div class="yf-grid">${defs.map((d) => inputFor(d, x[d.key], st)).join("")}</div><p class="hint small"><a href="#/fields?k=${esc(kind)}">Change these fields</a></p></details>`;
}
/** Read the block in the open editor into the record about to be saved. */
function readBlock(box, defs, prevX) {
  const inputs = {};
  for (const d of defs) {
    const els = [...box.querySelectorAll(`[name="x.${CSS.escape(d.key)}"]`)];
    if (!els.length) continue;
    if (d.type === "multi") inputs[d.key] = els.filter((e) => e.checked).map((e) => e.value);
    else if (d.type === "boolean") inputs[d.key] = els[0].checked ? "true" : "false";
    else if (d.type === "rating") inputs[d.key] = els.find((e) => e.checked)?.value ?? "";
    else inputs[d.key] = els[0].value;
  }
  return readValues(defs, inputs, prevX);
}
R.saveMergers.push((kind, raw, prev) => {
  if (typeof document === "undefined") return raw;
  const box = document.querySelector(`#paneldlg[open] .yf-block[data-cf-kind="${kind}"]`);
  if (!box) return raw;
  const boxId = box.dataset.cfId;
  if (boxId ? boxId !== raw.id : !!prev) return raw; // the editor is for another record of this kind
  const { x, errors } = readBlock(box, defsOf(H.state(), kind), raw.x ?? prev?.x);
  if (errors.length) H.toast(`Not saved in your fields: ${errors[0]}`);
  return { ...raw, x: Object.keys(x).length ? x : undefined };
});

// every editor gets the block: the generic form ("record") and the purpose-built ones
const PANEL_KIND = { tripedit: "trip", placeedit: "place", loanedit: "loan", peeredit: "peer", loyedit: "loyalty", "kn-edit": "note", billedit: "bill", expedit: "expense", resedit: "reservation", checkedit: "checklist", planedit: "plan" };
function wrapPanels() {
  for (const name of ["record", ...Object.keys(PANEL_KIND)]) {
    const orig = R.panels[name];
    if (!orig || orig._cf) continue;
    const wrapped = (ctx, p) => {
      const html = orig(ctx, p);
      const kind = name === "record" ? p.rk : PANEL_KIND[name];
      if (!kind || typeof html !== "string" || !defsOf(ctx.state, kind).length) return html;
      const rec = p.draft || p.rec || (p.id ? byId(ctx.state, kind, p.id) : null) || {};
      const block = customBlock(kind, rec, ctx.state);
      const at = html.lastIndexOf('<footer class="rse-f');
      if (at > 0) return html.slice(0, at) + block + html.slice(at);
      const end = html.lastIndexOf("</form>");
      return end > 0 ? html.slice(0, end) + block + html.slice(end) : html + block;
    };
    wrapped._cf = true;
    R.panels[name] = wrapped;
  }
}
R.onDraw.push(wrapPanels); // after every module has registered its panels (and again if one replaces them)

/* ── the management page ───────────────────────────────────────────────── */

const E = { editing: null };
R.pages.fields = {
  title: "Your fields",
  render: (ctx) => {
    const st = ctx.state, all = hqOf(st).fields || {}, kind = KINDS[ctx.params?.k] && !NO_CUSTOM.includes(ctx.params.k) ? ctx.params.k : "";
    const head = header(ctx, { title: "Your fields", sub: "Add your own fields to any kind of record. They appear in its editor, are searched with it, and go wherever the record goes: backups, exports, encryption, privacy." });
    const withFields = Object.keys(all).filter((k) => KINDS[k]);
    const picker = `<form class="yf-pick" data-form="cf-kind"><label class="kxf"><span class="kxf-l">Record kind</span><span class="kx-sv"><select name="k" data-act-change="cf-kind">${kind ? "" : `<option value="">Choose a kind of record…</option>`}${kinds().map((k) => `<option value="${k}"${k === kind ? " selected" : ""}>${esc(KINDS[k].label)}${all[k]?.length ? ` (${all[k].length})` : ""}</option>`).join("")}</select></span></label></form>`;
    const overview = withFields.length ? `<section class="card"><div class="cardhead"><h2 data-ico="sliders">Kinds with your fields</h2></div><ul class="yf-kinds">${withFields.map((k) => `<li><a href="#/fields?k=${k}"><b>${esc(KINDS[k].label)}</b><small>${all[k].map((d) => esc(d.label)).join(", ")}</small></a></li>`).join("")}</ul></section>` : "";
    if (!kind) return `${head}<section class="card">${picker}</section>${overview || `<section class="card">${empty({ ico: "sliders", title: "No fields of your own yet", text: "Choose a kind of record above, then add fields: text, numbers, amounts, dates, yes/no, choices, ratings, links, durations, or a link to another record or document." })}</section>`}`;
    const defs = all[kind] || [], recs = list(st, kind), usage = fieldUsage(defs, recs);
    const group = KINDS[kind].sensitive;
    const ed = E.editing && E.editing.kind === kind ? E.editing : null;
    return `${head}<section class="card">${picker}
      <p class="hint small">${group ? `${icon("lock")} ${esc(KINDS[kind].label)} records are in a private group, so these values are too: off-site copies leave them out unless you allow it.` : `Values are part of each ${esc(KINDS[kind].label.toLowerCase())}: encrypted with it when record encryption is on, and in backups and exports.`}</p></section>
      <section class="card"><div class="cardhead"><h2 data-ico="list">${esc(KINDS[kind].label)} · ${plural(defs.length, "field")}</h2>${defs.length < MAX_FIELDS && !ed ? `<button type="button" class="btn sm primary" data-act="cf-new">${icon("plus")}<span>Add a field</span></button>` : ""}</div>
        ${defs.length ? `<ul class="yf-list">${defs.map((d, i) => `<li><div><b>${esc(d.label)}</b><small>${esc(FIELD_TYPES[d.type])}${d.options ? `: ${esc(d.options.join(", "))}` : ""}${d.ref ? `: ${esc(KINDS[d.ref]?.label || d.ref)}` : ""}${d.cur ? ` in ${esc(d.cur)}` : ""} · ${plural(usage[d.key] || 0, "record")} with a value</small></div>
          <span class="yf-acts"><button type="button" class="nav" data-act="cf-move" data-i="${i}" data-v="-1"${i === 0 ? " disabled" : ""} aria-label="Move ${esc(d.label)} up">↑</button><button type="button" class="nav" data-act="cf-move" data-i="${i}" data-v="1"${i === defs.length - 1 ? " disabled" : ""} aria-label="Move ${esc(d.label)} down">↓</button><button type="button" class="btn xs ghost" data-act="cf-edit" data-i="${i}">Edit</button><button type="button" class="btn xs ghost danger" data-act="cf-del" data-i="${i}">Delete</button></span></li>`).join("")}</ul>` : `<p class="hint">No fields on ${esc(KINDS[kind].label.toLowerCase())} records yet.</p>`}
        ${ed ? fieldForm(ed, kind) : ""}
      </section>
      ${defs.length && recs.length ? `<section class="card"><div class="cardhead"><h2 data-ico="grid">Filled in</h2><span class="hint small">Open a record to fill in or change its fields.</span></div>
        <div class="yf-table" role="region" aria-label="Values" tabindex="0"><table><thead><tr><th scope="col">${esc(KINDS[kind].label)}</th>${defs.map((d) => `<th scope="col">${esc(d.label)}</th>`).join("")}</tr></thead><tbody>
        ${recs.filter((r) => r.x).slice(0, 50).map((r) => `<tr><th scope="row"><button type="button" class="linkbtn" data-act="hq-edit" data-kind="${kind}" data-id="${esc(r.id)}">${esc(titleOf(r) || "Untitled")}</button></th>${defs.map((d) => `<td>${esc(displayValue(d, r.x?.[d.key], { lookup: (k, id) => titleOf(byId(st, k, id)), money: (n, c) => money(n, c) }))}</td>`).join("")}</tr>`).join("") || `<tr><td colspan="${defs.length + 1}" class="hint">None filled in yet.</td></tr>`}
        </tbody></table></div></section>` : ""}
      ${overview}`;
  },
};
function fieldForm(ed, kind) {
  const d = ed.def || {};
  const refKinds = kinds();
  return `<form class="yf-form" data-form="cf-save" data-kind="${kind}" data-i="${ed.i ?? ""}">
    <div class="yf-grid">
      <label class="kxf"><span class="kxf-l">Name</span><span class="kx-sv"><input name="label" required maxlength="60" value="${esc(d.label || "")}" placeholder="e.g. Seat preference" data-focus></span></label>
      <label class="kxf"><span class="kxf-l">Type</span><span class="kx-sv"><select name="type" data-act-change="cf-type"${d.key ? " disabled" : ""}>${Object.entries(FIELD_TYPES).map(([t, l]) => `<option value="${t}"${(ed.type || d.type || "text") === t ? " selected" : ""}>${esc(l)}</option>`).join("")}</select></span>${d.key ? `<small class="hint">The type is fixed once a field exists, so values stay valid.</small>` : ""}</label>
      ${["select", "multi"].includes(ed.type || d.type) ? `<label class="kxf wide"><span class="kxf-l">Choices, one per line</span><span class="kx-sv"><textarea name="options" rows="4" required>${esc((d.options || []).join("\n"))}</textarea></span></label>` : ""}
      ${(ed.type || d.type) === "ref" ? `<label class="kxf"><span class="kxf-l">Links to</span><span class="kx-sv"><select name="ref"${d.key ? " disabled" : ""}>${refKinds.map((k) => `<option value="${k}"${d.ref === k ? " selected" : ""}>${esc(KINDS[k].label)}</option>`).join("")}</select></span></label>` : ""}
      ${(ed.type || d.type) === "currency" ? `<label class="kxf"><span class="kxf-l">Currency</span><span class="kx-sv"><input name="cur" maxlength="3" value="${esc(d.cur || hqOf(H.state()).wealth.currency)}" pattern="[A-Za-z]{3}"></span></label>` : ""}
      <label class="kxf wide"><span class="kxf-l">Hint (optional)</span><span class="kx-sv"><input name="help" maxlength="120" value="${esc(d.help || "")}"></span></label>
    </div>
    <div class="formfoot"><button type="button" class="btn" data-act="cf-cancel">Cancel</button><button class="btn primary">${d.key ? "Save field" : "Add field"}</button></div>
  </form>`;
}
function saveDefs(kind, defs) { const hq = hqOf(H.state()); saveHQ({ ...hq, fields: { ...(hq.fields || {}), [kind]: defs } }); }
const setK = (k) => H.setRouteParams({ ...(H.ctx().params || {}), k });
R.acts["cf-kind"] = (el) => { E.editing = null; setK(el.value); return false; };
R.acts["cf-new"] = () => { E.editing = { kind: H.ctx().params?.k, type: "text" }; return true; };
R.acts["cf-edit"] = (el) => { const kind = H.ctx().params?.k; E.editing = { kind, i: Number(el.dataset.i), def: defsOf(H.state(), kind)[Number(el.dataset.i)] }; return true; };
R.acts["cf-cancel"] = () => { E.editing = null; return true; };
R.acts["cf-type"] = (el) => { if (E.editing) E.editing.type = el.value; const f = el.closest("form"); if (f && E.editing) E.editing.def = { ...(E.editing.def || {}), label: f.elements.label.value, help: f.elements.help.value }; return true; };
R.acts["cf-move"] = (el) => { const kind = H.ctx().params?.k, defs = defsOf(H.state(), kind).slice(), i = Number(el.dataset.i), j = i + Number(el.dataset.v); if (j < 0 || j >= defs.length) return false; [defs[i], defs[j]] = [defs[j], defs[i]]; saveDefs(kind, defs); return false; };
R.forms["cf-save"] = (f) => {
  const kind = f.dataset.kind, defs = defsOf(H.state(), kind).slice(), i = f.dataset.i === "" ? null : Number(f.dataset.i);
  const old = i != null ? defs[i] : null;
  const label = f.elements.label.value.trim();
  if (!label) return;
  const type = old?.type || f.elements.type.value;
  const def = { key: old?.key || keyFromLabel(label, defs.map((d) => d.key)), label, type };
  if (["select", "multi"].includes(type)) def.options = f.elements.options.value.split("\n").map((s) => s.trim()).filter(Boolean);
  if (type === "ref") def.ref = old?.ref || f.elements.ref.value;
  if (type === "currency") def.cur = (f.elements.cur?.value || "USD").toUpperCase();
  if (f.elements.help.value.trim()) def.help = f.elements.help.value.trim();
  if (["select", "multi"].includes(type) && !def.options.length) { H.toast("Add at least one choice"); return; }
  if (i != null) defs[i] = def; else defs.push(def);
  E.editing = null; // before saving: forms don't redraw by themselves, the save does
  saveDefs(kind, defs);
  H.toast(i != null ? "Field saved" : `Added "${label}" to ${KINDS[kind].label.toLowerCase()} records`);
};
R.acts["cf-del"] = (el) => {
  const kind = H.ctx().params?.k, st = H.state(), defs = defsOf(st, kind), d = defs[Number(el.dataset.i)];
  if (!d) return false;
  const recs = list(st, kind, { archived: true }), n = fieldUsage([d], recs)[d.key] || 0;
  if (!confirm(`Delete the field "${d.label}"?${n ? ` ${n} record${n === 1 ? " has" : "s have"} a value; the values are kept (hidden) unless you also clear them next.` : ""}`)) return false;
  saveDefs(kind, defs.filter((x) => x.key !== d.key));
  if (n && confirm(`Also clear "${d.label}" from ${plural(n, "record")}? This changes those records (each keeps its history).`)) {
    for (const p of clearPlan(d.key, recs)) { const r = recs.find((x) => x.id === p.id); if (r) saveRecord(kind, { ...r, x: p.x }, { silent: true }); }
    H.toast(`Field deleted and cleared from ${plural(n, "record")}`);
  } else H.toast(n ? "Field deleted; its values are kept" : "Field deleted");
  return false;
};
