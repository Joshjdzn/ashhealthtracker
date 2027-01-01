/* ──────────────────────────────────────────────────────────────────────────
   Sprint 07, milestone 40: the purpose-built editors everywhere.

   Travel and Wealth records have their own editors (tiles, steppers, split
   editors, live previews). A record opened from anywhere else (the Action
   Center, search, the calendar, a link chip) used to fall back to the
   generic field list; here the generic "new" and "edit" actions route those
   kinds to their editors instead. Everything else keeps the generic form
   (see docs/INTERACTION_DESIGN.md for what's transformed and what isn't).

   Imported last (index.js): it wraps actions other modules define.
   ────────────────────────────────────────────────────────────────────────── */
import { R, H, byId } from "./registry.js";
import { hqOf } from "./records.js";
import { openRes } from "./resedit.js";
import { openBill } from "./wealthplus.js";
import { openExp } from "./tripplan.js";

const preset = (el) => { try { return el.dataset.preset ? JSON.parse(el.dataset.preset) : {}; } catch { return {}; } };
const cur = () => hqOf(H.state()).wealth.currency;
const ROUTES = {
  trip: (rec, isNew) => H.openPanel({ kind: "tripedit", draft: isNew ? { _new: true, status: "planned", with: [], currency: cur(), ...rec } : structuredClone(rec), wide: true }),
  reservation: (rec, isNew) => (isNew ? openRes({ tripId: rec.tripId, type: rec.type, preset: rec }) : openRes({ id: rec.id })),
  bill: (rec, isNew) => openBill(isNew ? { kind: "bill", status: "active", ...rec } : rec),
  loan: (rec, isNew) => H.openPanel({ kind: "loanedit", draft: isNew ? { _new: true, dir: "lent", type: "personal", method: "zero", perYear: 12, status: "active", start: H.ctx().today, currency: cur(), ...rec } : structuredClone(rec), wide: true }),
  expense: (rec) => openExp(rec),
  peer: (rec, isNew) => H.openPanel({ kind: "peeredit", draft: isNew ? { _new: true, dir: "received", currency: cur(), date: H.ctx().today, ...rec } : structuredClone(rec) }),
  place: (rec, isNew) => H.openPanel({ kind: "placeedit", draft: isNew ? { _new: true, status: "saved", category: "sight", tripIds: [], ...rec } : structuredClone(rec) }),
};
export const routedKinds = Object.keys(ROUTES);

const baseNew = R.acts["hq-new"], baseEdit = R.acts["hq-edit"];
R.acts["hq-new"] = (el) => {
  const route = ROUTES[el.dataset.kind];
  if (!route || !R.panels[{ trip: "tripedit", reservation: "resedit", bill: "billedit", loan: "loanedit", expense: "expedit", peer: "peeredit", place: "placeedit" }[el.dataset.kind]]) return baseNew(el);
  route(preset(el), true);
  return false;
};
R.acts["hq-edit"] = (el) => {
  const route = ROUTES[el.dataset.kind];
  const rec = route && byId(H.state(), el.dataset.kind, el.dataset.id);
  if (!rec) return baseEdit(el);
  route(rec, false);
  return false;
};
