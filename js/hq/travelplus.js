/* ──────────────────────────────────────────────────────────────────────────
   Sprint 10: Travel additions in the trip workspace.

   - Overview: "Suggested for this trip" (proposals from the trip's own
     records, each added to preparation or packing only when you tap Add)
     and reference facts for the countries it visits (currency, time zone,
     emergency number, plugs), labelled as reference to check.
   - Options tab: stays, flights and other options compared side by side
     before booking (in the trip's currency where a rate exists). Picking
     one books nothing.
   - Travellers tab: emergency contacts for this trip.
   Logic in travel3.js (pure, tested). Nothing here changes a booking.
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, section, money, plural } from "./kit.js";
import { R, H, list, byId, saveRecord } from "./registry.js";
import { newId } from "./records.js";
import { TAB, TABS, tctx } from "./travelview.js";
import { tripSuggestions, countriesOf, compareOptions, REFERENCE_CHECKED } from "./travel3.js";
import { segmented } from "./ix.js";

const getCopy = () => { try { return JSON.parse(localStorage.getItem("ash.offline.v1") || "null"); } catch { return null; } };
const OPT_KIND = { stay: ["Stays", "bed"], flight: ["Flights", "plane"], train: ["Trains", "train"], car: ["Cars", "car"], activity: ["Things to do", "ticket"], other: ["Other", "dots"] };

/* ── overview: suggestions and reference ── */
const baseOverview = TAB.overview;
TAB.overview = (t, trip, ctx) => {
  const html = baseOverview(t, trip, ctx);
  const sug = tripSuggestions(trip, { today: t.today, homeCurrency: t.cur, rates: t.rates, docs: t.docs, reservations: t.reservations, bridged: list(t.st, "bridged"), offlineSaved: getCopy()?.tripId === trip.id });
  const cs = countriesOf(trip);
  const extra = `${sug.length ? section("Suggested for this trip", `<ul class="tps">${sug.map((s) => `<li><span class="tps-i">${icon(s.add.to === "packing" ? "bag" : "list")}</span><span class="tps-t"><b>${esc(s.text)}</b><small>${esc(s.why)}</small>${s.source ? `<em>${esc(s.source)}</em>` : ""}</span><button type="button" class="btn xs" data-act="tps-add" data-trip="${esc(trip.id)}" data-id="${esc(s.id)}">${icon("plus")}<span>Add to ${s.add.to === "packing" ? "packing" : "preparation"}</span></button></li>`).join("")}</ul><p class="hint small">From this trip's own records. Nothing is added until you tap Add; each goes away once something like it is on your lists.</p>`, { ico: "spark" }) : ""}
    ${cs.length ? section("Good to know", `<dl class="tpr">${cs.map((c) => `<div class="tpr-c"><dt>${esc(c.name)}</dt><dd><span><small>Currency</small>${esc(c.currency)}</span><span><small>Time zone</small>${esc(c.tz.replace(/_/g, " "))}</span><span><small>Emergency</small>${esc(c.emergency)}</span><span><small>Plugs</small>${esc(c.plugs)}</span>${c.schengen ? `<span><small>Area</small>Schengen</span>` : ""}</dd></div>`).join("")}</dl><p class="hint small">Reference facts checked by hand (${esc(REFERENCE_CHECKED)}), not live data. Entry rules change: check official sources before you go.</p>`, { ico: "globe" }) : ""}`;
  return html.replace(/<\/div>\s*$/, `${extra}</div>`);
};
R.acts["tps-add"] = (el) => {
  const t = tctx(H.ctx()), trip = byId(t.st, "trip", el.dataset.trip); if (!trip) return false;
  const s = tripSuggestions(trip, { today: t.today, homeCurrency: t.cur, rates: t.rates, docs: t.docs, reservations: t.reservations, bridged: list(t.st, "bridged"), offlineSaved: getCopy()?.tripId === trip.id }).find((x) => x.id === el.dataset.id);
  if (!s) return false;
  const next = s.add.to === "packing" ? { ...trip, packing: [...(trip.packing || []), { id: newId("pk"), done: false, qty: 1, ...s.add.item }] } : { ...trip, prep: [...(trip.prep || []), { id: newId("pp"), done: false, ...s.add.item }] };
  if (saveRecord("trip", next, { silent: true })) H.toast(`Added to ${s.add.to === "packing" ? "packing" : "preparation"}`);
  return false;
};

/* ── options tab ── */
if (!TABS.some(([v]) => v === "compare")) TABS.splice(TABS.findIndex(([v]) => v === "reservations") + 1, 0, ["compare", "Options", "scale"]);
TAB.compare = (t, tr) => {
  const cur = tr.currency || t.cur;
  const groups = compareOptions(tr, t.rates, cur);
  return `<div class="tpo">
    <div class="tpo-bar"><p class="hint">Stays, flights and other options you're weighing, side by side. Picking one books nothing: when you book, add it under Bookings.</p>
      <button type="button" class="btn primary sm" data-act="tpo-new" data-trip="${esc(tr.id)}">${icon("plus")}<span>Add an option</span></button></div>
    ${groups.length ? groups.map((g) => section(OPT_KIND[g.kind]?.[0] || g.kind, `<div class="tpo-grid">${g.items.map((o) => `<article class="tpo-c${o.picked ? " on" : ""}">
        <header><b>${esc(o.name)}</b>${o.picked ? `<span class="hq-chip ok">${icon("check")}Picked</span>` : o.cheapest ? `<span class="hq-chip">Lowest price</span>` : ""}</header>
        <div class="tpo-p">${o.price != null ? `<b>${money(o.price, o.currency || cur)}</b>${o.currency && o.currency !== cur ? `<small>${o.inTrip != null ? `≈ ${money(o.inTrip, cur)}` : "no exchange rate entered"}</small>` : ""}${o.perNight != null ? `<small>${money(o.perNight, cur)} a night · ${plural(o.nights, "night")}</small>` : ""}` : `<small>No price noted</small>`}</div>
        ${o.pros ? `<p class="tpo-pc pro">${icon("plus")}<span>${esc(o.pros)}</span></p>` : ""}${o.cons ? `<p class="tpo-pc con">${icon("minus")}<span>${esc(o.cons)}</span></p>` : ""}${o.note ? `<p class="hint small">${esc(o.note)}</p>` : ""}
        <footer>${o.url ? `<a class="btn xs ghost" href="${esc(o.url)}" target="_blank" rel="noopener noreferrer nofollow">${icon("external")}<span>Open</span></a>` : ""}<button type="button" class="btn xs${o.picked ? "" : " primary"}" data-act="tpo-pick" data-trip="${esc(tr.id)}" data-id="${esc(o.id)}" aria-pressed="${!!o.picked}">${o.picked ? "Unpick" : "Pick this"}</button><button type="button" class="btn xs ghost" data-act="tpo-edit" data-trip="${esc(tr.id)}" data-id="${esc(o.id)}">${icon("edit")}<span class="sr-only">Edit ${esc(o.name)}</span></button></footer>
      </article>`).join("")}</div>`, { ico: OPT_KIND[g.kind]?.[1] || "dots" })).join("")
      : section("", `<p class="hint">Nothing to compare yet. Add the places to stay or flights you're choosing between, with their price and what you like or don't.</p>`)}
  </div>`;
};
R.acts["tpo-new"] = (el) => { H.openPanel({ kind: "tpoedit", trip: el.dataset.trip, draft: { kind: "stay", name: "", currency: byId(H.state(), "trip", el.dataset.trip)?.currency || tctx(H.ctx()).cur } }); return false; };
R.acts["tpo-edit"] = (el) => { const tr = byId(H.state(), "trip", el.dataset.trip); const o = (tr?.options || []).find((x) => x.id === el.dataset.id); if (o) H.openPanel({ kind: "tpoedit", trip: tr.id, draft: structuredClone(o) }); return false; };
R.acts["tpo-pick"] = (el) => {
  const tr = byId(H.state(), "trip", el.dataset.trip); if (!tr) return false;
  const o = (tr.options || []).find((x) => x.id === el.dataset.id); if (!o) return false;
  // one pick per kind: picking a stay unpicks the other stays
  const options = tr.options.map((x) => (x.id === o.id ? { ...x, picked: !x.picked } : x.kind === o.kind && !o.picked ? { ...x, picked: false } : x));
  saveRecord("trip", { ...tr, options }, { silent: true }); H.render(); return false;
};
R.panels.tpoedit = (ctx, p) => {
  const d = p.draft;
  return `<form class="rse" data-form="tpoedit"><header class="rse-h"><div><div class="eyebrow">Options</div><h2>${d.id ? "Edit option" : "Add an option"}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    ${segmented({ name: "kind", value: d.kind || "stay", label: "Kind", options: Object.entries(OPT_KIND).map(([v, [l]]) => [v, l]) })}
    <div class="kx-grid"><label class="kxf wide"><span class="kxf-l">Name</span><span class="kx-sv wide"><input name="name" required maxlength="200" value="${esc(d.name || "")}" placeholder="Seaside apartment in Plaka" data-focus></span></label>
      <label class="kxf"><span class="kxf-l">Price (total)</span><span class="kx-sv"><input name="price" type="number" step="any" min="0" inputmode="decimal" value="${esc(d.price ?? "")}"></span></label>
      <label class="kxf"><span class="kxf-l">Currency</span><span class="kx-sv"><input name="currency" maxlength="3" value="${esc(d.currency || "")}"></span></label>
      <label class="kxf"><span class="kxf-l">Nights (stays)</span><span class="kx-sv"><input name="nights" type="number" min="0" max="365" inputmode="numeric" value="${esc(d.nights ?? "")}"></span></label>
      <label class="kxf wide"><span class="kxf-l">Link</span><span class="kx-sv wide"><input name="url" type="url" value="${esc(d.url || "")}"></span></label>
      <label class="kxf wide"><span class="kxf-l">What you like</span><span class="kx-sv wide"><input name="pros" maxlength="500" value="${esc(d.pros || "")}"></span></label>
      <label class="kxf wide"><span class="kxf-l">What you don't</span><span class="kx-sv wide"><input name="cons" maxlength="500" value="${esc(d.cons || "")}"></span></label>
      <label class="kxf wide"><span class="kxf-l">Notes</span><span class="kx-sv wide"><input name="note" maxlength="500" value="${esc(d.note || "")}"></span></label></div>
    <footer class="rse-f">${d.id ? `<button type="button" class="btn ghost danger" data-act="tpo-del">Remove</button>` : ""}<button type="button" class="btn" data-close>Cancel</button><button class="btn primary">${d.id ? "Save" : "Add"}</button></footer></form>`;
};
R.forms.tpoedit = (f) => {
  const p = H.panel(); const tr = p && byId(H.state(), "trip", p.trip); if (!tr) return false;
  const e = f.elements;
  const o = { ...p.draft, id: p.draft.id || newId("op"), kind: f.querySelector('[name="kind"]:checked')?.value || "other", name: e.name.value.trim(), price: e.price.value === "" ? undefined : Number(e.price.value), currency: (e.currency.value || "").toUpperCase() || undefined, nights: e.nights.value === "" ? undefined : Number(e.nights.value), url: e.url.value.trim() || undefined, pros: e.pros.value.trim() || undefined, cons: e.cons.value.trim() || undefined, note: e.note.value.trim() || undefined };
  const options = p.draft.id ? tr.options.map((x) => (x.id === o.id ? o : x)) : [...(tr.options || []), o];
  if (saveRecord("trip", { ...tr, options }, { silent: true })) { H.closePanel(); H.toast(p.draft.id ? "Saved" : "Option added"); }
  return false;
};
R.acts["tpo-del"] = () => { const p = H.panel(); const tr = p && byId(H.state(), "trip", p.trip); if (!tr) return false; saveRecord("trip", { ...tr, options: tr.options.filter((x) => x.id !== p.draft.id) }, { silent: true }); H.closePanel(); H.toast("Removed"); return false; };

/* ── travellers tab: emergency contacts ── */
const baseTravelers = TAB.travelers;
TAB.travelers = (t, tr, ctx) => {
  const html = baseTravelers(t, tr, ctx);
  const em = tr.emergency || [];
  const cs = countriesOf(tr);
  return html.replace(/<\/div>\s*$/, `${section("Emergency contacts", `${em.length ? `<ul class="tpe">${em.map((x) => `<li><span><b>${esc(x.name)}</b><small>${esc([x.role, x.note].filter(Boolean).join(" · "))}</small></span>${x.phone ? `<a class="btn xs" href="tel:${esc(x.phone.replace(/[^\d+]/g, ""))}">${icon("phone")}<span>${esc(x.phone)}</span></a>` : ""}<button type="button" class="btn xs ghost" data-act="tpe-del" data-trip="${esc(tr.id)}" data-id="${esc(x.id)}" aria-label="Remove ${esc(x.name)}">×</button></li>`).join("")}</ul>` : `<p class="hint small">No one noted yet.</p>`}
    <form class="tpe-f" data-form="tpe-add" data-trip="${esc(tr.id)}"><input name="name" required maxlength="120" placeholder="Name" aria-label="Name"><input name="phone" maxlength="40" placeholder="Phone" inputmode="tel" aria-label="Phone"><input name="role" maxlength="80" placeholder="Who (hotel, family…)" aria-label="Who they are"><button class="btn sm">${icon("plus")}<span>Add</span></button></form>
    ${cs.length ? `<p class="hint small">Local emergency numbers (reference): ${cs.map((c) => `${esc(c.name)} ${esc(c.emergency)}`).join(" · ")}. Ash HQ never calls anyone for you.</p>` : ""}`, { ico: "siren" })}</div>`);
};
R.forms["tpe-add"] = (f) => {
  const tr = byId(H.state(), "trip", f.dataset.trip); if (!tr) return false;
  const e = f.elements;
  if (saveRecord("trip", { ...tr, emergency: [...(tr.emergency || []), { id: newId("em"), name: e.name.value.trim(), phone: e.phone.value.trim() || undefined, role: e.role.value.trim() || undefined }] }, { silent: true })) H.toast("Added");
  return false;
};
R.acts["tpe-del"] = (el) => { const tr = byId(H.state(), "trip", el.dataset.trip); if (tr) saveRecord("trip", { ...tr, emergency: (tr.emergency || []).filter((x) => x.id !== el.dataset.id) }, { silent: true }); return false; };
