/* ──────────────────────────────────────────────────────────────────────────
   Where Ash HQ's departments plug in. Each department module adds its pages,
   actions, forms, panels and save hooks here when it's imported; app.js
   merges them into its own maps. Keeps app.js from growing a section per
   department, and keeps each department in its own files.

   H holds the app's helpers (state, commit, render, openPanel, toast…),
   handed over once at start by app.js (initHQ).
   ────────────────────────────────────────────────────────────────────────── */
import { cleanRecord, cleanHQ, KIND_IDS, KINDS, newId } from "./records.js";
import { recordForm, readRecordForm } from "./kit.js";
import { layoutFor } from "./forms.js";

export const R = {
  pages: {},   // id → { title, render(ctx) }
  acts: {},    // data-act name → fn(el) (return false: no redraw)
  forms: {},   // data-form name → fn(form)
  panels: {},  // panel kind → fn(ctx, panel) → html
  hooks: {},   // record kind → fn(rec, prev, ctx) before saving (may return a changed rec, or false to take the save over)
  external: {}, // record kind → { owns(rec, prev), save(rec, prev, opts), remove(rec) } for records another service holds
  after: {},   // record kind → fn(rec, prev) after saving
  quick: [],   // quick actions: { id, label, icon, dept, act, data, when?(ctx) }
  summaries: {}, // dept id → fn(ctx) → { value, label, detail, items… } for the Overview
  counts: {},  // nav count element id → fn(ctx) → number or "" (the small numbers in the rail)
  drafts: {},  // record kind → fn(rec) → the draft its form opens with (e.g. split an instant into date and time)
  widgets: {}, // command-center widgets other modules add: id → { label, dept, ico, sizes, render(ctx, w) } (see widgets.js)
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
export function putRecord(kind, rec, { force = false } = {}) {
  return async () => {
    const key = `${kind}:${rec.id}`;
    const r = await H.api.putItem(kind, force ? rec : { ...rec, _base: stamps.get(key) });
    if (r?.item?.updatedAt) stamps.set(key, r.item.updatedAt);
    return r;
  };
}

export function saveRecord(kind, raw, { silent = false, quiet = false, onSaved = null } = {}) {
  const st = H.state();
  // exploring samples: anything new is a sample too, kept on this page only
  if (st.explore && !isDemo(raw)) raw = { ...raw, id: `demo_${raw.id || newId(kind.slice(0, 2))}` };
  else if (st.demo && !isDemo(raw)) H.leaveDemo();
  const prev = byId(H.state(), kind, raw.id);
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
  const send = putRecord(kind, rec);
  const how = { key: `${kind}:${rec.id}`, conflict: { kind, rec, label: KINDS[kind].label } };
  if (quiet) H.deliver(send, how).then((r) => onSaved?.(r));
  else { const p = H.commit(send, how); if (onSaved) Promise.resolve(p).then(() => onSaved("sent")); }
  R.after[kind]?.(rec, prev);
  if (!silent && !prev) H.flashSaved?.();
  return rec;
}

export function deleteRecord(kind, id) {
  const s = H.state();
  const rec = byId(s, kind, id);
  if (rec && !isDemo(rec) && R.external[kind]?.owns(rec, rec)) { R.external[kind].remove(rec); return; }
  s.library = { ...s.library, [`${kind}s`]: (s.library?.[`${kind}s`] || []).filter((r) => r.id !== id) };
  if (!rec || isDemo(rec)) { H.render(); return; }
  H.commit(() => H.api.deleteItem(kind, id));
}

/** Change a few fields of a record and save it. */
export function patchRecord(kind, id, fields) {
  const rec = byId(H.state(), kind, id);
  if (!rec) return null;
  return saveRecord(kind, { ...rec, ...fields });
}

/** Save HQ settings (meta "hq"): checked, kept in state at once, then sent. Settings aren't sample data, so they're saved in sample mode too. */
export function saveHQ(next) {
  const st = H.state();
  st.hq = cleanHQ(next);
  H.commit(() => H.api.putHQ(st.hq));
}

/* ── the generic record form and its actions ───────────────────────────── */

const parsePreset = (s) => { try { return s ? JSON.parse(s) : {}; } catch { return {}; } };

R.acts["hq-new"] = (el) => {
  const kind = el.dataset.kind;
  if (!KINDS[kind]) return false;
  const draft = { _new: true, ...parsePreset(el.dataset.preset) };
  H.openPanel({ kind: "record", rk: kind, draft: R.drafts[kind]?.(draft) || draft });
  return false;
};
R.acts["hq-edit"] = (el) => {
  const rec = byId(H.state(), el.dataset.kind, el.dataset.id);
  if (!rec) return false;
  H.openPanel({ kind: "record", rk: el.dataset.kind, draft: R.drafts[el.dataset.kind]?.({ ...rec }) || { ...rec } });
  return false;
};
R.acts["hq-del"] = (el) => {
  const kind = el.dataset.kind;
  const rec = byId(H.state(), kind, el.dataset.id);
  if (!rec) return false;
  if (!confirm(`Delete this ${KINDS[kind].label.toLowerCase()}${rec.title || rec.name ? ` — “${rec.title || rec.name}”` : ""}? This can't be undone (a backup has it until it rolls off).`)) return false;
  H.closePanel();
  deleteRecord(kind, rec.id);
  H.toast(`${KINDS[kind].label} deleted`);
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
  if (rec) { H.closePanel(); H.toast(_new ? `${KINDS[kind].label} added` : "Saved"); }
};

R.panels.record = (ctx, p) => recordForm({ kind: p.rk, rec: p.draft, layout: layoutFor(p.rk, { ...ctx, _editing: p.draft?.id }), ...(p.opts || {}) });

export { KIND_IDS };
