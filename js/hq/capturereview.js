/* ──────────────────────────────────────────────────────────────────────────
   Sprint 10: the Capture 2.0 review sheet.
   When a captured line reads as more than one thing (a dinner with people
   and a price, a call, a birthday, a gift idea), "Review" opens a sheet of
   proposals from capture2.js: each with a tick, what it would do (create,
   add to one you have, or link to what already exists), why, and any
   duplicate it found. Nothing is created until you press Create; names
   not in People are only added if you tick them. The records made
   together link to each other, so memory and the Time Machine see them as
   one moment. A linked bank charge is never edited: the new records point
   at it.
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon } from "./kit.js";
import { R, H, list, byId, saveRecord, patchRecord } from "./registry.js";
import { hqOf, newId } from "./records.js";
import { planCapture } from "./capture2.js";

const KIND_ICO = { restaurant: "utensils", interaction: "users", txn: "card", expense: "receipt", experience: "sparkles", person: "user" };
const ACTION = { create: "New", update: "Add to yours", link: "Link, no copy" };

/** The plan for a line, from your own records. */
export function planFor(text, st = H.state(), today = H.ctx().today) {
  return planCapture(text, {
    people: list(st, "person"), restaurants: list(st, "restaurant"), trips: list(st, "trip"),
    interactions: list(st, "interaction"), txns: list(st, "txn"), currency: hqOf(st).wealth.currency,
  }, today);
}

R.panels["cap-review"] = (ctx, p) => {
  const plan = p.plan;
  const name = (id) => byId(ctx.state, "person", id)?.name || "";
  const n = plan.items.filter((x) => p.on[x.id]).length + Object.values(p.names).filter(Boolean).length;
  return `<div class="qk rev crv"><header><div><div class="eyebrow">Review before anything is created</div><h2>${esc(p.text)}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    ${plan.trip ? `<p class="crv-ctx">${icon("plane")} During <b>${esc(plan.trip.name)}</b></p>` : ""}
    <ul class="crv-list">${plan.items.map((x) => `<li class="crv-i${p.on[x.id] ? " on" : ""}${x.dup ? " dup" : ""}">
      <label class="crv-l"><input type="checkbox" data-act-change="cr-toggle" data-i="${esc(x.id)}"${p.on[x.id] ? " checked" : ""}><span class="crv-ico">${icon(KIND_ICO[x.kind] || "plus")}</span>
        <span class="crv-b"><b>${esc(x.title)}</b>${x.detail ? `<small>${esc(x.detail)}${x.fields?.people?.length || x.fields?.visit?.people?.length ? ` · with ${esc((x.fields.people || x.fields.visit.people).map(name).join(", "))}` : ""}</small>` : ""}<em>${esc(x.why)}</em>
          ${x.dup ? `<span class="crv-dup">${icon("alert")} ${esc(x.dup.title)}: left unticked so nothing is doubled</span>` : ""}</span>
        <span class="crv-a ${x.action}">${ACTION[x.action]}</span></label></li>`).join("")}
      ${plan.unknown.map((nm) => `<li class="crv-i${p.names[nm] ? " on" : ""}"><label class="crv-l"><input type="checkbox" data-act-change="cr-name" data-n="${esc(nm)}"${p.names[nm] ? " checked" : ""}><span class="crv-ico">${icon("user")}</span><span class="crv-b"><b>Add ${esc(nm)} to People</b><em>Not in your People yet. Left unticked: a name alone isn't a person you know.</em></span><span class="crv-a create">New</span></label></li>`).join("")}
    </ul>
    <p class="hint small">Read from your words and your records, with no AI. A linked charge stays exactly as your bank sent it; the new records point at it.</p>
    <div class="med-acts"><button type="button" class="btn ghost" data-act="cr-keep">Keep as one capture</button><button type="button" class="btn primary" data-act="cr-go"${n ? "" : " disabled"}>${icon("check")}<span>${n ? `Create ${n === 1 ? "1 thing" : `${n} things`}` : "Nothing ticked"}</span></button></div></div>`;
};

/** Opens the review for a capture you kept (data-id) or the line in the box (the closest form). */
R.acts["cap-review"] = (el) => {
  const c = el.dataset.id ? byId(H.state(), "capture", el.dataset.id) : null;
  const text = c ? c.text : el.closest("form")?.elements.t?.value.trim();
  if (!text) return false;
  const plan = planFor(text);
  if (!plan.items.length) { H.toast("Nothing more to split out: file it as it is"); return false; }
  document.getElementById("quickdlg")?.open && document.getElementById("quickdlg").close();
  H.openPanel({ kind: "cap-review", text, captureId: c?.id || null, plan, on: Object.fromEntries(plan.items.map((x) => [x.id, x.on])), names: Object.fromEntries(plan.unknown.map((nm) => [nm, false])) });
  return false;
};
R.acts["cr-toggle"] = (el) => { const p = H.panel(); if (p?.kind === "cap-review") { p.on[el.dataset.i] = el.checked; H.refreshPanel(); } return false; };
R.acts["cr-name"] = (el) => { const p = H.panel(); if (p?.kind === "cap-review") { p.names[el.dataset.n] = el.checked; H.refreshPanel(); } return false; };
R.acts["cr-keep"] = () => {
  const p = H.panel();
  if (p?.kind !== "cap-review") return false;
  if (!p.captureId) saveRecord("capture", { text: p.text, suggested: p.plan.classic.kind, status: "inbox" }, { silent: true });
  H.closePanel(); H.toast("Kept in Captures");
  return false;
};

/** Creates what's ticked: new people first, then the records, each linked to the others; the capture is marked filed. */
R.acts["cr-go"] = () => {
  const p = H.panel();
  if (p?.kind !== "cap-review") return false;
  const st = H.state(), today = H.ctx().today;
  const picked = p.plan.items.filter((x) => p.on[x.id]);
  const newPeople = Object.entries(p.names).filter(([, v]) => v).map(([nm]) => ({ id: newId("pe"), name: nm }));
  for (const np of newPeople) saveRecord("person", np, { silent: true, quiet: true });
  const extraIds = newPeople.map((x) => x.id);
  const withNew = (ids = []) => [...new Set([...ids, ...extraIds])];
  // ids first, so every record can carry links to the rest from its first save
  const made = picked.filter((x) => x.action === "create" || (x.kind === "restaurant" && x.action === "update")).map((x) => ({ x, k: x.kind, id: x.kind === "restaurant" && x.action === "update" ? x.fields.restaurantId : newId(x.kind.slice(0, 2)) }));
  const txn = picked.find((x) => x.kind === "txn");
  const linksFor = (self) => [...made.filter((m) => m !== self).map((m) => ({ k: m.k, id: m.id, rel: "capture" })), ...(txn ? [{ k: "txn", id: txn.fields.txnId, rel: "paid by" }] : [])];
  let count = 0;
  for (const m of made) {
    const f = m.x.fields;
    if (m.k === "restaurant") {
      const prev = f.restaurantId ? byId(st, "restaurant", f.restaurantId) : null;
      const visit = { ...f.visit, people: withNew(f.visit.people) };
      const rec = prev ? { ...prev, visits: [...(prev.visits || []), visit], links: mergeLinks(prev.links, linksFor(m)) } : { id: m.id, name: f.name, status: "been", tripId: f.tripId || undefined, visits: [visit], links: linksFor(m) };
      if (saveRecord("restaurant", rec, { silent: true, quiet: true })) count++;
    } else if (m.k === "interaction") {
      if (saveRecord("interaction", { id: m.id, ...f, people: withNew(f.people), txnId: txn?.fields.txnId, tripId: f.tripId || undefined, links: linksFor(m) }, { silent: true, quiet: true })) count++;
    } else if (m.k === "expense") {
      if (saveRecord("expense", { id: m.id, ...f, links: linksFor(m) }, { silent: true, quiet: true })) count++;
    } else if (m.k === "experience") {
      if (saveRecord("experience", { id: m.id, ...f, people: withNew(f.people), tripId: f.tripId || undefined, links: linksFor(m) }, { silent: true, quiet: true })) count++;
    }
  }
  for (const x of picked.filter((y) => y.kind === "person" && y.action === "update")) if (patchRecord("person", x.fields.personId, x.fields.patch)) count++;
  count += newPeople.length;
  if (p.captureId) patchRecord("capture", p.captureId, { status: "filed", filedKind: "several", filedId: made[0]?.id, filedAt: today });
  H.closePanel();
  document.querySelectorAll("form[data-form='cap-add']").forEach((f) => { f.reset(); const pv = f.querySelector("[data-cap-preview]"); if (pv) pv.hidden = true; });
  H.render();
  H.toast(`Created ${count === 1 ? "1 thing" : `${count} things`}${made.length > 1 ? ", linked to each other" : ""}`, made[0] ? { label: "Memory", run: () => { location.hash = `#/memory?k=${made[0].k}&id=${encodeURIComponent(made[0].id)}`; } } : undefined);
  return false;
};
const mergeLinks = (a = [], b = []) => { const seen = new Set(); return [...a, ...b].filter((l) => { const k = `${l.k}:${l.id}`; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 60); };
