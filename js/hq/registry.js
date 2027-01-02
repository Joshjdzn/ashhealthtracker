/* ──────────────────────────────────────────────────────────────────────────
   Where Ash HQ's departments plug in. Each department module adds its pages,
   actions, forms, panels and save hooks here when it's imported; app.js
   merges them into its own maps. Keeps app.js from growing a section per
   department, and keeps each department in its own files.

   H holds the app's helpers (state, commit, render, openPanel, toast…),
   handed over once at start by app.js (initHQ).
   ────────────────────────────────────────────────────────────────────────── */
import { cleanRecord, cleanHQ, KIND_IDS, KINDS, newId, withoutSamples } from "./records.js";
import { recordForm, readRecordForm, rememberFields } from "./kit.js";
import { previews } from "./ix.js";
import { layoutFor } from "./forms.js";
import { buildIndex, deletePlan, unlinkPatch } from "./links.js";
import { esc } from "../charts.js";

export const R = {
  pages: {},   // id → { title, render(ctx) }
  acts: {},    // data-act name → fn(el) (return false: no redraw)
  forms: {},   // data-form name → fn(form)
  panels: {},  // panel kind → fn(ctx, panel) → html
  hooks: {},   // record kind → fn(rec, prev, ctx) before saving (may return a changed rec, or false to take the save over)
  external: {}, // record kind → { owns(rec, prev), save(rec, prev, opts), remove(rec) } for records another service holds
  after: {},   // record kind → fn(rec, prev) after saving
  saveMergers: [], // fn(kind, raw, prev) → raw: adds what an open editor holds outside its own form (your own fields, customfieldsview.js)
  quick: [],   // quick actions: { id, label, icon, dept, act, data, when?(ctx) }
  summaries: {}, // dept id → fn(ctx) → { value, label, detail, items… } for the Overview
  counts: {},  // nav count element id → fn(ctx) → number or "" (the small numbers in the rail)
  drafts: {},  // record kind → fn(rec) → the draft its form opens with (e.g. split an instant into date and time)
  widgets: {}, // command-center widgets other modules add: id → { label, dept, ico, sizes, render(ctx, w) } (see widgets.js)
  ovContext: [], // Overview cards shown only when they matter: { id, covers: [widget ids it replaces], render(ctx) → html | "" }
  shownNeeds: new Set(), // titles "Needs you" showed on this draw, so widgets below don't repeat them
};

export let H = null;
export function initHQ(helpers) { H = helpers; }

/* ── records in state ──────────────────────────────────────────────────── */

export const list = (state, kind, { archived = false } = {}) => (state?.library?.[`${kind}s`] || []).filter((r) => archived || !r.archived);
export const byId = (state, kind, id) => (state?.library?.[`${kind}s`] || []).find((r) => r.id === id) || null;
export const isDemo = (rec) => String(rec?.id || "").startsWith("demo_");

/** Save a record: checked here, kept in state at once, then sent. Leaves sample mode first. */
/* Versions: the server's updatedAt for each record, as last seen. A save sends it as _base; the server
   refuses (409) if what it holds is newer, so an edit made offline, or in a stale tab, can never
   silently overwrite a change made elsewhere. Only server times are used, never this device's clock. */
export const stamps = new Map(); // "kind:id" → updatedAt
export function rememberStamps(library) {
  stamps.clear();
  for (const k of Object.keys(KINDS)) for (const r of library?.[`${k}s`] || []) if (r?.updatedAt && !isDemo(r)) stamps.set(`${k}:${r.id}`, r.updatedAt);
}
/** A save of one record, sent with the version it was based on; the reply's version becomes the new base. */
export function putRecord(kind, rec, { force = false, by = null } = {}) {
  return async () => {
    const key = `${kind}:${rec.id}`;
    const r = await H.api.putItem(kind, { ...rec, ...(force ? {} : { _base: stamps.get(key) }), ...(by ? { _by: by } : {}) });
    if (r?.item?.updatedAt) stamps.set(key, r.item.updatedAt);
    // the server keeps the change history; take its copy so a history view is current without a reload
    if (r?.item?.hist) { const l = H.state().library?.[`${kind}s`]; const i = l ? l.findIndex((x) => x.id === rec.id) : -1; if (i >= 0) l[i] = { ...l[i], hist: r.item.hist }; }
    return r;
  };
}

export function saveRecord(kind, raw, { silent = false, quiet = false, onSaved = null, by = null } = {}) {
  const st = H.state();
  // exploring samples: anything new is a sample too, kept on this page only
  if (st.explore && !isDemo(raw)) raw = { ...raw, id: `demo_${raw.id || newId(kind.slice(0, 2))}` };
  else if (st.demo && !isDemo(raw)) H.leaveDemo();
  const prev = byId(H.state(), kind, raw.id);
  for (const m of R.saveMergers) { try { raw = m(kind, raw, prev) || raw; } catch (e) { console.warn("saveMerger", e); } }
  let rec = cleanRecord(kind, { ...raw, createdAt: prev?.createdAt || raw.createdAt });
  if (!rec) { H.toast(`That ${KINDS[kind].label.toLowerCase()} is missing something it needs.`); return null; }
  // a record that lives in another service (a Google Calendar event) is changed there first and only
  // shown changed here once that service has accepted it: nothing claims success before it's confirmed
  if (!isDemo(rec) && R.external[kind]?.owns(rec, prev)) { R.external[kind].save(rec, prev, { silent, onSaved }); return rec; }
  const s = H.state();
  // an edited record keeps its place in its list; a new one goes on the end
  const cur = s.library?.[`${kind}s`] || [];
  s.library = { ...s.library, [`${kind}s`]: cur.some((r) => r.id === rec.id) ? cur.map((r) => (r.id === rec.id ? rec : r)) : [...cur, rec] };
  if (isDemo(rec)) { if (!quiet) H.render(); onSaved?.("sample"); return rec; } // sample records are never sent
  // quiet: saved without redrawing the page (autosave while you type). onSaved hears how it went:
  // "saved" once the server has it, "queued" while offline, "failed" if it was refused.
  const send = putRecord(kind, rec, { by });
  const how = { key: `${kind}:${rec.id}`, conflict: { kind, rec, label: KINDS[kind].label } };
  if (quiet) H.deliver(send, how).then((r) => onSaved?.(r));
  else { const p = H.commit(send, how); if (onSaved) Promise.resolve(p).then(() => onSaved("sent")); }
  R.after[kind]?.(rec, prev);
  if (!silent && !prev) H.flashSaved?.();
  return rec;
}

/**
 * Delete a record. Resolves with what's needed to undo it: { kind, rec, bin } (bin: the server's Recently deleted key).
 * Records another service holds (a Google event) go through that service instead.
 */
export function deleteRecord(kind, id) {
  const s = H.state();
  const rec = byId(s, kind, id);
  if (rec && !isDemo(rec) && R.external[kind]?.owns(rec, rec)) { R.external[kind].remove(rec); return Promise.resolve(null); }
  s.library = { ...s.library, [`${kind}s`]: (s.library?.[`${kind}s`] || []).filter((r) => r.id !== id) };
  if (!rec || isDemo(rec)) { H.render(); return Promise.resolve(rec ? { kind, rec, bin: null } : null); }
  let bin = null;
  return Promise.resolve(H.commit(async () => { const r = await H.api.deleteItem(kind, id); bin = r?.bin || null; return r; })).then(() => ({ kind, rec, bin }));
}

/** Put deleted records back: from Recently deleted when the server kept them, otherwise from this page's copy. */
async function undoDelete(gone, relinked = []) {
  const s = H.state();
  for (const g of gone) {
    if (!g) continue;
    if (g.bin) {
      try { const r = await H.api.restoreBin(g.bin); if (r?.item) { const l = s.library?.[`${g.kind}s`] || []; s.library = { ...s.library, [`${g.kind}s`]: [...l.filter((x) => x.id !== r.item.id), r.item] }; stamps.set(`${g.kind}:${r.item.id}`, r.item.updatedAt); continue; } }
      catch (e) { H.toast(e?.message || "Couldn't restore it"); }
    }
    saveRecord(g.kind, g.rec, { silent: true });
  }
  for (const r of relinked) saveRecord(r.kind, r.rec, { silent: true, quiet: true });
  H.render();
  H.toast("Restored");
}

/** Delete with care: a record with nothing linked goes at once (with Undo); anything linked shows what it touches first. */
export function confirmDelete(kind, id) {
  const s = H.state();
  const rec = byId(s, kind, id);
  if (!rec) return;
  if (!isDemo(rec) && R.external[kind]?.owns(rec, rec)) {
    if (!confirm(`Delete this ${KINDS[kind].label.toLowerCase()}${rec.title || rec.name ? ` — “${rec.title || rec.name}”` : ""}?`)) return;
    H.closePanel(); deleteRecord(kind, id); return;
  }
  const plan = deletePlan(buildIndex(s.library || {}), kind, id);
  if (!plan.owned.length && !plan.unlink.length) {
    H.closePanel();
    deleteRecord(kind, id).then((g) => H.toast(`${KINDS[kind].label} deleted`, g ? { label: "Undo", run: () => undoDelete([g]) } : null));
    return;
  }
  H.openPanel({ kind: "delplan", rk: kind, id, plan });
}
R.panels.delplan = (ctx, p) => {
  const { plan } = p;
  const name = (x) => esc(x.label || "Untitled");
  const kl = (k) => esc(KINDS[k]?.label || k);
  return `<form class="dlp" data-form="delplan" data-kind="${p.rk}" data-id="${esc(p.id)}">
    <h2>Delete ${esc(plan.target?.name || plan.target?.title || KINDS[p.rk].label.toLowerCase())}?</h2>
    <p class="hint">It goes to Recently deleted for 30 days, so you can put it back.</p>
    ${plan.owned.length ? `<fieldset class="dlp-g"><legend>Part of it — tick any to delete too</legend>
      ${plan.owned.map((o) => `<label class="dlp-row"><input type="checkbox" name="also" value="${o.k}:${esc(o.id)}"${o.suggest ? " checked" : ""}><span><b>${name(o)}</b><small>${kl(o.k)}${o.financial ? " · holds money or a bank match: kept unless you tick it" : ""}</small></span></label>`).join("")}
    </fieldset>` : ""}
    ${plan.unlink.length ? `<fieldset class="dlp-g"><legend>Linked — these stay, without the link</legend>
      <ul class="dlp-list">${plan.unlink.slice(0, 12).map((u) => `<li><b>${name(u)}</b><small>${kl(u.k)}</small></li>`).join("")}${plan.unlink.length > 12 ? `<li class="hint">and ${plan.unlink.length - 12} more</li>` : ""}</ul>
    </fieldset>` : ""}
    <div class="actions"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn danger">Delete</button></div>
  </form>`;
};
R.forms.delplan = async (f) => {
  const kind = f.dataset.kind, id = f.dataset.id;
  const s = H.state();
  const plan = H.panel()?.plan || deletePlan(buildIndex(s.library || {}), kind, id);
  const also = new Set([...f.querySelectorAll('input[name="also"]:checked')].map((x) => x.value));
  H.closePanel();
  const relinked = [];
  const goneKeys = new Set([`${kind}:${id}`, ...also]);
  // records that stay lose the link to anything deleted
  for (const u of [...plan.unlink, ...plan.owned.filter((o) => !also.has(`${o.k}:${o.id}`))]) {
    const r = byId(s, u.k, u.id);
    if (!r) continue;
    let patch = {};
    for (const g of goneKeys) { const [gk, ...gi] = g.split(":"); Object.assign(patch, unlinkPatch(u.k, { ...r, ...patch }, { k: gk, id: gi.join(":") })); }
    if (Object.keys(patch).length) { relinked.push({ kind: u.k, rec: r }); saveRecord(u.k, { ...r, ...patch }, { silent: true, quiet: true }); }
  }
  const gone = [];
  for (const g of also) { const [gk, ...gi] = g.split(":"); gone.push(await deleteRecord(gk, gi.join(":"))); }
  gone.push(await deleteRecord(kind, id));
  H.render();
  H.toast(`Deleted${gone.length > 1 ? ` ${gone.length} records` : ""}`, { label: "Undo", run: () => undoDelete(gone, relinked) });
};

/** Change a few fields of a record and save it. */
export function patchRecord(kind, id, fields) {
  const rec = byId(H.state(), kind, id);
  if (!rec) return null;
  return saveRecord(kind, { ...rec, ...fields });
}

/**
 * Save HQ settings (meta "hq"): checked, kept in state at once, then sent. Every settings change goes through
 * here (nothing else calls putHQ), so this is where sample mode's rule lives:
 * - Exploring sample data (state.explore): the change applies in this tab only and is never sent. “Back to my
 *   data” reloads your real settings from the server, so nothing you tried while exploring sticks.
 * - Otherwise it's sent, without any reference to a sample record (withoutSamples: Travel Mode on a sample trip, a
 *   snoozed sample item, a sample record on a dashboard…), so sample ids never reach your real settings. The page
 *   keeps them until it reloads, so in first-run sample mode what you pinned still shows.
 * quiet: no redraw (autosave while you type). Resolves with how it went: "sample" (kept in this tab), or what
 * the save did ("saved", "queued", "failed"…).
 */
export function saveHQ(next, { quiet = false } = {}) {
  const st = H.state();
  st.hq = cleanHQ(next);
  if (st.explore) {
    if (!quiet) H.render();
    return Promise.resolve("sample");
  }
  const hq = cleanHQ(withoutSamples(st.hq));
  const send = () => H.api.putHQ(hq);
  const done = quiet ? H.deliver(send) : H.commit(send);
  H.enforceLocalPrivacy?.(); // a privacy permission for this device taken away: those unsent edits leave storage now
  return done;
}

/* ── the generic record form and its actions ───────────────────────────── */

const parsePreset = (s) => { try { return s ? JSON.parse(s) : {}; } catch { return {}; } };

R.acts["hq-new"] = (el) => {
  const kind = el.dataset.kind;
  if (!KINDS[kind]) return false;
  const start = parsePreset(el.dataset.preset);
  const draft = { _new: true, ...start };
  H.openPanel({ kind: "record", rk: kind, draft: R.drafts[kind]?.(draft) || draft, start });
  return false;
};
R.acts["hq-edit"] = (el) => {
  const rec = byId(H.state(), el.dataset.kind, el.dataset.id);
  if (!rec) return false;
  H.openPanel({ kind: "record", rk: el.dataset.kind, draft: R.drafts[el.dataset.kind]?.({ ...rec }) || { ...rec } });
  return false;
};
R.acts["hq-del"] = (el) => {
  if (!byId(H.state(), el.dataset.kind, el.dataset.id)) return false;
  confirmDelete(el.dataset.kind, el.dataset.id);
  return false;
};
/** data-kind, data-id, data-field, data-value (JSON or text). */
R.acts["hq-set"] = (el) => {
  let v = el.dataset.value;
  try { v = JSON.parse(v); } catch { /* text */ }
  patchRecord(el.dataset.kind, el.dataset.id, { [el.dataset.field]: v });
  return false;
};
R.acts["hq-archive"] = (el) => {
  const rec = byId(H.state(), el.dataset.kind, el.dataset.id);
  if (!rec) return false;
  H.closePanel();
  patchRecord(el.dataset.kind, rec.id, { archived: !rec.archived });
  H.toast(rec.archived ? "Restored" : "Archived");
  return false;
};

R.forms.record = (f) => {
  const kind = f.dataset.kind;
  const panel = H.panel();
  const prev = panel?.draft || byId(H.state(), kind, f.dataset.id) || {};
  const { _new, ...base } = prev;
  let raw = readRecordForm(f, base);
  if (R.hooks[kind]) {
    const hooked = R.hooks[kind](raw, _new ? null : base, H.ctx());
    if (hooked === false) return; // the hook took the save over (e.g. a preview before Google sends invitations)
    raw = hooked || raw;
  }
  const rec = saveRecord(kind, raw);
  if (!rec) return;
  rememberFields(kind, layoutFor(kind, H.ctx()), rec);
  H.closePanel();
  H.toast(_new ? `${KINDS[kind].label} added` : "Saved");
  // "Add and start another": a fresh form with the same starting details (the preset it opened with, e.g. a trip
  // or an account) and the fields marked remember; never the values just typed
  if (_new && f.dataset.next === "1") setTimeout(() => { const d = { _new: true, ...(panel?.start || {}) }; H.openPanel({ kind: "record", rk: kind, draft: R.drafts[kind]?.(d) || d, start: panel?.start || {} }); }, 0);
};
R.acts["rec-next"] = (el) => { const f = el.closest("form"); if (!f) return false; f.dataset.next = "1"; if (!f.reportValidity || f.reportValidity()) f.requestSubmit(); else delete f.dataset.next; return false; };

R.panels.record = (ctx, p) => recordForm({ kind: p.rk, rec: p.draft, layout: layoutFor(p.rk, { ...ctx, _editing: p.draft?.id }), today: ctx.today, hasPreview: !!previews[`rec-${p.rk}`], ...(p.opts || {}) });

export { KIND_IDS };
