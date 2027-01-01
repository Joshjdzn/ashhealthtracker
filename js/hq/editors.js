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
import { R, H, byId, list, saveRecord } from "./registry.js";
import { hqOf } from "./records.js";
import { esc, icon, money, shortDate, readRecordForm } from "./kit.js";
import { segmented, tiles, more, preview, previews } from "./ix.js";
import { rewardView } from "./wealth2.js";
import { openRes } from "./resedit.js";
import { openBill } from "./wealthplus.js";
import { openExp } from "./tripplan.js";
import { openChecklist, openPlan } from "./listedit.js";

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
  // Sprint 08: rules open the Rules editor; rewards balances get their own editor (they had a title-only form)
  autorule: (rec, isNew) => (isNew ? R.acts["ru-new"]?.() : R.acts["ru-edit"]?.({ dataset: { id: rec.id } })),
  loyalty: (rec, isNew) => H.openPanel({ kind: "loyedit", draft: isNew ? { _new: true, type: "points", balances: [], ...rec } : structuredClone(rec), wide: true }),
  // Sprint 09: checklists and plans get list editors (listedit.js)
  checklist: (rec, isNew) => openChecklist(rec, isNew),
  plan: (rec, isNew) => openPlan(rec, isNew),
  // Sprint 10: notes open the Knowledge editor (knowledgeview.js)
  note: (rec, isNew) => H.openPanel({ kind: "kn-edit", rec: isNew ? { kind: "note", title: "", ...rec } : structuredClone(rec) }),
};
const PANEL_OF = { trip: "tripedit", reservation: "resedit", bill: "billedit", loan: "loanedit", expense: "expedit", peer: "peeredit", place: "placeedit", autorule: "ruleedit", loyalty: "loyedit", checklist: "checkedit", plan: "planedit", note: "kn-edit" };
export const routedKinds = Object.keys(ROUTES);

const baseNew = R.acts["hq-new"], baseEdit = R.acts["hq-edit"];
R.acts["hq-new"] = (el) => {
  const route = ROUTES[el.dataset.kind];
  if (!route || !R.panels[PANEL_OF[el.dataset.kind]]) return baseNew(el);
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


/* ── rewards balances (Sprint 08): a balance you enter is kept as a dated entry, so history stays ── */
const LOY_TYPES = [{ v: "points", label: "Points", ico: "star" }, { v: "miles", label: "Miles", ico: "plane" }, { v: "cashback", label: "Cash back", ico: "coins" }, { v: "other", label: "Other", ico: "dots" }];
R.panels.loyedit = (ctx, p) => {
  const d = p.draft, v = rewardView(d), st = ctx.state;
  const cards = list(st, "account").filter((a) => !a.archived && ["credit", "checking", "savings"].includes(a.type));
  const hist = (d.balances || []).slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8);
  return `<form class="rse hq-form hf2 has-prev" data-form="loyedit" data-kind="loyalty" data-id="${esc(d.id || "")}">
    <header class="rse-h"><div><div class="eyebrow">Rewards and points</div><h2>${d._new ? "New rewards balance" : esc(d.program)}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <div class="hf-cols"><div class="hf-main"><div class="hf-grid">
      <div class="kxf wide"><label class="kxf-l" for="loy-p">Programme</label><span class="kx-sv wide"><input id="loy-p" name="f.program" value="${esc(d.program || "")}" required maxlength="120" placeholder="e.g. Airline miles, card points" data-focus></span></div>
      <div class="kxf wide">${tiles({ name: "f.type", value: d.type || "points", options: LOY_TYPES, label: "Kind", compact: true })}</div>
      <div class="kxf"><label class="kxf-l" for="loy-b">Balance today</label><span class="kx-sv money"><input id="loy-b" type="number" name="bal" value="${esc(v.balance ?? "")}" step="any" inputmode="decimal" placeholder="${v.balance == null ? "Not recorded" : ""}"></span><em class="kxf-h">${v.asOf ? `Last recorded ${esc(shortDate(v.asOf))}. A new number is kept as today's entry; older ones stay.` : "Kept as today's entry."}</em></div>
      <div class="kxf"><label class="kxf-l" for="loy-x">Expires (optional)</label><span class="kx-sv"><input id="loy-x" type="date" name="f.expires" value="${esc(d.expires || "")}"></span></div>
    </div>
    ${more("Value and linked card", `<div class="hf-grid">
      <div class="kxf"><label class="kxf-l" for="loy-v">Your value per point</label><span class="kx-sv"><input id="loy-v" type="number" name="f.valuePer" value="${esc(d.valuePer ?? "")}" step="any" min="0" inputmode="decimal"><em>¢</em></span><em class="kxf-h">Your own figure; points are never counted as cash.</em></div>
      <div class="kxf"><label class="kxf-l" for="loy-s">Where that value comes from</label><span class="kx-sv wide"><input id="loy-s" name="f.valueSource" value="${esc(d.valueSource || "")}" maxlength="200"></span></div>
      ${cards.length ? `<div class="kxf wide"><label class="kxf-l" for="loy-a">Earned with</label><span class="kx-sv wide"><select id="loy-a" name="f.accountId"><option value="">None</option>${cards.map((a) => `<option value="${esc(a.id)}"${a.id === d.accountId ? " selected" : ""}>${esc(a.name)}</option>`).join("")}</select></span></div>` : ""}
      <div class="kxf wide"><label class="kxf-l" for="loy-n">Notes</label><textarea id="loy-n" name="f.notes" rows="2" maxlength="1000">${esc(d.notes || "")}</textarea></div>
    </div>`)}
    ${hist.length ? more("Balance history", `<ul class="hq-list">${hist.map((h) => `<li><span class="hq-row"><span class="rt"><b>${esc(shortDate(h.date))} ${h.date.slice(0, 4)}</b></span><b>${Number(h.amount).toLocaleString("en-US")}</b></span></li>`).join("")}</ul>`, { count: String((d.balances || []).length) }) : ""}
    </div><div class="hf-side" role="complementary"><span class="kx-prev-l">Preview</span>${preview("loy")}</div></div>
    <footer class="rse-f">${!d._new ? `<button type="button" class="btn danger ghost" data-act="hq-del" data-kind="loyalty" data-id="${esc(d.id)}">Delete</button>` : ""}<button type="button" class="btn" data-close>Cancel</button><button class="btn primary">${d._new ? "Add" : "Save"}</button></footer>
  </form>`;
};
previews.loy = (form) => {
  const bal = form.elements.bal.value === "" ? null : Number(form.elements.bal.value), vp = form.elements["f.valuePer"]?.value === "" ? null : Number(form.elements["f.valuePer"]?.value);
  const type = form.querySelector('[name="f.type"]:checked')?.value || "points";
  const c = hqOf(H.state()).wealth.currency;
  return `<div class="rp"><div class="rp-h">${icon(LOY_TYPES.find((t) => t.v === type)?.ico || "star")}<div class="rp-t"><b${form.elements["f.program"].value ? "" : ' class="ph"'}>${esc(form.elements["f.program"].value || "Programme")}</b><small>${esc(LOY_TYPES.find((t) => t.v === type)?.label || "")}</small></div></div>
    <div class="rp-big">${bal == null ? "—" : bal.toLocaleString("en-US")}</div>
    <p class="rp-line">${bal != null && vp != null ? `About ${money((bal * vp) / 100, c)} at your ${vp}¢ (estimated, not cash).` : "Not valued: points aren't counted as cash."}</p></div>`;
};
R.forms.loyedit = (f) => {
  const p = H.panel(); if (!p) return;
  const { _new, ...base } = p.draft;
  const raw = readRecordForm(f, base);
  const t = H.ctx().today, typed = f.elements.bal.value.trim();
  if (typed !== "") {
    const n = Number(typed);
    if (!Number.isFinite(n)) { H.toast("The balance needs to be a number"); return; }
    const last = rewardView(base).balance;
    if (last !== n) raw.balances = [...(base.balances || []).filter((b) => b.date !== t), { date: t, amount: n }];
  }
  if (saveRecord("loyalty", raw)) { H.closePanel(); H.toast(_new ? "Rewards balance added" : "Saved"); }
};
