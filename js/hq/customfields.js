/* Ash HQ: your own fields on existing records (Sprint 11 §21). Pure and Node-importable.

   Definitions live in HQ settings (`hq.fields`: kind → [field]); values live on the record itself, under `x`
   ({ key: value }). Because values are part of the record, they go wherever the record goes: saved and
   versioned with it, encrypted with it when record encryption is on, in backups, exports and restores, in
   its privacy group (a field on a trip is as private as the trip), deleted with it, and searched with it.

   Two levels of checking, neither executes anything:
   - cleanCustom (in cleanRecord, on every save and on the server): shape only. Keys are short lowercase
     names; a value is a bounded string, a finite number, true/false, a short list of strings, or a link
     { k, id } to another record. Anything else is dropped. A restore keeps values even for a field whose
     definition was deleted, so nothing is lost by accident.
   - valueFor (in the form): the field's own type (a date is a date, a rating 1–5, a URL http(s) only,
     a choice one of its options). */

export const FIELD_TYPES = {
  text: "Text", number: "Number", currency: "Amount", date: "Date", datetime: "Date and time", boolean: "Yes / no",
  select: "One choice", multi: "Several choices", rating: "Rating (1–5)", url: "Link (URL)", ref: "Another record",
  photo: "Photo (from Documents)", doc: "Document", duration: "Duration",
};
export const MAX_FIELDS = 12, MAX_KEYS = 24;
const KEY_RE = /^[a-z][a-z0-9]{0,23}$/;
const ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
const KIND_RE = /^[a-z]{2,20}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DT_RE = /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/;
// kinds that can't carry custom fields: copies of other apps' data, logs Ash writes, saved conversations
export const NO_CUSTOM = ["bridged", "autolog", "askchat", "capture"];

const str = (v, n) => (typeof v === "string" ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim().slice(0, n) : "");
const validDate = (k) => DATE_RE.test(k) && !Number.isNaN(Date.parse(`${k}T00:00:00Z`)) && new Date(`${k}T00:00:00Z`).toISOString().slice(0, 10) === k;

/** A key from a label: "Seat preference" → "seatpreference" (unique against taken). */
export function keyFromLabel(label, taken = []) {
  const base = String(label || "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "").replace(/^[0-9]+/, "").slice(0, 20) || "field";
  let k = base, n = 2;
  while (taken.includes(k)) k = `${base}${n++}`.slice(0, 24);
  return k;
}

/** Definitions, checked: kind → up to 12 fields { key, label, type, options?, ref?, cur?, help? }. */
export function cleanFieldDefs(raw, knownKinds = null) {
  const out = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [kind, list] of Object.entries(raw).slice(0, 80)) {
    if (!KIND_RE.test(kind) || NO_CUSTOM.includes(kind) || (knownKinds && !knownKinds.includes(kind)) || !Array.isArray(list)) continue;
    const keys = new Set(), defs = [];
    for (const d of list) {
      if (!d || typeof d !== "object" || typeof d.key !== "string" || !KEY_RE.test(d.key) || keys.has(d.key) || !Object.hasOwn(FIELD_TYPES, d.type)) continue;
      const label = str(d.label, 60);
      if (!label) continue;
      keys.add(d.key);
      const def = { key: d.key, label, type: d.type };
      if (d.type === "select" || d.type === "multi") { const opts = [...new Set((Array.isArray(d.options) ? d.options : []).map((o) => str(o, 60)).filter(Boolean))].slice(0, 20); if (!opts.length) continue; def.options = opts; }
      if (d.type === "ref") { if (typeof d.ref !== "string" || !KIND_RE.test(d.ref)) continue; def.ref = d.ref; }
      if (d.type === "currency") def.cur = /^[A-Z]{3}$/.test(d.cur || "") ? d.cur : "USD";
      const help = str(d.help, 120); if (help) def.help = help;
      defs.push(def);
      if (defs.length >= MAX_FIELDS) break;
    }
    if (defs.length) out[kind] = defs;
  }
  return out;
}

/** Shape-only check of a record's values (every save, server and browser). → object or undefined */
export function cleanCustom(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const out = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!KEY_RE.test(k) || Object.keys(out).length >= MAX_KEYS) continue; // keys are own strings from Object.entries
    if (typeof v === "string") { const s = str(v, 2000); if (s) out[k] = s; }
    else if (typeof v === "number") { if (Number.isFinite(v) && Math.abs(v) <= 1e13) out[k] = v; }
    else if (typeof v === "boolean") out[k] = v;
    else if (Array.isArray(v)) { const l = [...new Set(v.map((x) => str(x, 200)).filter(Boolean))].slice(0, 20); if (l.length) out[k] = l; }
    else if (v && typeof v === "object" && typeof v.k === "string" && typeof v.id === "string" && KIND_RE.test(v.k) && ID_RE.test(v.id)) out[k] = { k: v.k, id: v.id }; // (test(undefined) would match "undefined")
  }
  return Object.keys(out).length ? out : undefined;
}

/**
 * A value from what was entered (strings from the form; a list for "several choices"), by the field's type.
 * → { value } (undefined = cleared) or { error }
 */
export function valueFor(def, input) {
  const s = Array.isArray(input) ? input : String(input ?? "").trim();
  if (def.type === "multi") { const l = (Array.isArray(s) ? s : s.split(",")).map((x) => String(x).trim()).filter((x) => def.options.includes(x)); return { value: l.length ? l : undefined }; }
  if (def.type === "boolean") return { value: s === true || s === "true" || s === "on" || s === "yes" ? true : s === "false" || s === "no" ? false : undefined };
  if (s === "") return { value: undefined };
  switch (def.type) {
    case "text": return { value: str(s, 2000) };
    case "number": case "currency": { const n = Number(String(s).replace(/,/g, "")); return Number.isFinite(n) && Math.abs(n) <= 1e13 ? { value: def.type === "currency" ? Math.round(n * 100) / 100 : n } : { error: `${def.label}: a number, please` }; }
    case "date": return validDate(s) ? { value: s } : { error: `${def.label}: a date (YYYY-MM-DD)` };
    case "datetime": return DT_RE.test(s) && validDate(s.slice(0, 10)) ? { value: s } : { error: `${def.label}: a date and time` };
    case "select": return def.options.includes(s) ? { value: s } : { error: `${def.label}: choose one of the options` };
    case "rating": { const n = Number(s); return Number.isInteger(n) && n >= 1 && n <= 5 ? { value: n } : { error: `${def.label}: 1 to 5` }; }
    case "url": { try { const u = new URL(s); return /^https?:$/.test(u.protocol) && !u.username && !u.password ? { value: u.href.slice(0, 2000) } : { error: `${def.label}: an http or https link` }; } catch { return { error: `${def.label}: an http or https link` }; } }
    case "duration": { const m = /^(?:(\d{1,4})\s*h)?\s*(?:(\d{1,4})\s*m(?:in)?)?$/i.exec(s); const n = m && (m[1] || m[2]) ? Number(m[1] || 0) * 60 + Number(m[2] || 0) : /^\d{1,6}$/.test(s) ? Number(s) : NaN; return Number.isFinite(n) && n <= 525600 ? { value: n } : { error: `${def.label}: minutes, or like 1h 30m` }; }
    case "ref": case "photo": case "doc": { const [k, id] = String(s).split(":"); const want = def.type === "ref" ? def.ref : "doc"; return KIND_RE.test(k) && ID_RE.test(id || "") && (!want || k === want) ? { value: { k, id } } : { error: `${def.label}: pick a record` }; }
    default: return { value: undefined };
  }
}

/** Read a set of entered values against the definitions. → { x, errors } (x: only the defined keys, cleared ones removed) */
export function readValues(defs, inputs, prev = {}) {
  const x = { ...(prev || {}) }, errors = [];
  for (const d of defs) {
    if (!(d.key in inputs)) continue;
    const r = valueFor(d, inputs[d.key]);
    if (r.error) { errors.push(r.error); continue; }
    if (r.value === undefined) delete x[d.key]; else x[d.key] = r.value;
  }
  return { x: cleanCustom(x) || {}, errors };
}

/** Plain text for a value (titles of linked records come from lookup(k, id)). */
export function displayValue(def, v, { lookup = () => null, money = (n, c) => `${n} ${c}` } = {}) {
  if (v == null || v === "") return "";
  switch (def?.type) {
    case "boolean": return v ? "Yes" : "No";
    case "multi": return Array.isArray(v) ? v.join(", ") : String(v);
    case "rating": return `${"★".repeat(Math.max(0, Math.min(5, v)))}${"☆".repeat(Math.max(0, 5 - v))}`;
    case "currency": return money(v, def.cur || "USD");
    case "duration": return v >= 60 ? `${Math.floor(v / 60)} h${v % 60 ? ` ${v % 60} min` : ""}` : `${v} min`;
    case "datetime": return String(v).replace("T", " ");
    case "ref": case "photo": case "doc": return v && typeof v === "object" ? lookup(v.k, v.id) || "A record that's gone" : "";
    default: return Array.isArray(v) ? v.join(", ") : String(v);
  }
}

/** The searchable text of a record's values (strings and choices; not numbers or links). */
export const customHay = (rec) => Object.values(rec?.x || {}).flatMap((v) => (typeof v === "string" ? [v] : Array.isArray(v) ? v : [])).join(" ");

/** How many records have a value for each field (for the management page, and before deleting a field). */
export function fieldUsage(defs, records) {
  const out = {};
  for (const d of defs || []) out[d.key] = (records || []).filter((r) => r?.x && r.x[d.key] != null).length;
  return out;
}
/** Remove one field's values from records (when you delete the field and choose to clear them too). → [{ id, x }] */
export function clearPlan(key, records) {
  return (records || []).filter((r) => r?.x && key in r.x).map((r) => { const { [key]: _gone, ...rest } = r.x; return { id: r.id, x: Object.keys(rest).length ? rest : undefined }; });
}
