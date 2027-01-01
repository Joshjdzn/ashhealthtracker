/* ──────────────────────────────────────────────────────────────────────────
   Sprint 10 §30 (built in Sprint 11): the Emergency Centre (#/emergency) in
   Lifestyle. Who to call as big tap-to-call tiles, the medical facts you
   chose to keep here, insurance and roadside numbers, where documents are
   kept, instructions for a helper and a preparedness checklist, plus the
   local emergency number when you're on a trip (from the reference facts,
   dated). An emergency card shares only the parts you tick, as a printout,
   text, or a private link that expires and can be turned off; medical
   details start unticked. A copy can be kept on this device for offline
   use only if you switch it on. Nothing here calls or messages anyone.
   Logic in emergency.js (pure, tested).
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, header, section, empty, plural, shortDate } from "./kit.js";
import { R, H, list, byId, saveRecord } from "./registry.js";
import { hqOf } from "./records.js";
import { segmented } from "./ix.js";
import { CARD_PARTS, PREP_DEFAULTS, gaps, buildCard, cardBody, cardText } from "./emergency.js";
import { shareHtml } from "./share.js";
import { COUNTRY, REFERENCE_CHECKED, countriesOf } from "./travel3.js";

const OFF_KEY = "ash.emergency.v1";
const OFF_DAYS = 30;
const recOf = (st) => list(st, "emergency")[0] || null;
const blank = () => ({ id: "emergency", contacts: [], medical: {}, insurance: [], vehicle: {}, docs: [], instructions: "", checklist: PREP_DEFAULTS.map((text) => ({ text, done: false })) });
const telHref = (p) => `tel:${String(p || "").replace(/[^\d+]/g, "")}`;
const INS = { health: "Health", travel: "Travel", car: "Car", home: "Home", life: "Life", other: "Other" };

/** The trip you're on (or starting within two days) and its local emergency number from the reference facts. */
function travelNow(st, today) {
  const soon = new Date(`${today}T12:00:00Z`); soon.setUTCDate(soon.getUTCDate() + 2);
  const k2 = soon.toISOString().slice(0, 10);
  const t = list(st, "trip").find((x) => x.status !== "cancelled" && x.start && x.start <= k2 && (x.end || x.start) >= today);
  if (!t) return null;
  const code = countriesOf(t)[0];
  const c = code ? COUNTRY[code] : null;
  return { trip: t.name, tripId: t.id, country: c?.name || "", number: c?.emergency || "", note: c ? `From Ash HQ's reference facts, checked ${REFERENCE_CHECKED}. Check locally.` : "", emergency: t.emergency || [] };
}
function lookups(st) {
  return { person: (id) => byId(st, "person", id), medication: (id) => byId(st, "medication", id), provider: (id) => byId(st, "provider", id), doc: (id) => byId(st, "doc", id), asset: (id) => byId(st, "asset", id) };
}

R.pages.emergency = {
  title: "Emergency",
  render: (ctx) => {
    const st = ctx.state, k = ctx.today, e = recOf(st) || blank(), saved = !!recOf(st);
    const L = lookups(st), tr = travelNow(st, k);
    const contacts = (e.contacts || []).map((c) => ({ ...c, p: c.personId ? L.person(c.personId) : null })).map((c) => ({ ...c, name: c.name || c.p?.name || "", phone: c.phone || c.p?.phone || "" })).sort((a, b) => Number(!!b.primary) - Number(!!a.primary));
    const g = gaps(e, { today: k });
    const m = e.medical || {};
    const off = (() => { try { return JSON.parse(localStorage.getItem(OFF_KEY) || "null"); } catch { return null; } })();
    const edit = (sec, label = "Edit") => `<button type="button" class="linkbtn" data-act="em-edit" data-s="${sec}">${label}</button>`;
    return `${header(ctx, { title: "Emergency", sub: "Who to call and what a helper should know, in one place. Nothing here contacts anyone: numbers are links you tap.", actions: `<button type="button" class="btn primary" data-act="em-share">${icon("share")}<span>Emergency card</span></button>` })}
      ${tr?.number ? `<section class="card em-local"><span class="em-siren">${icon("siren")}</span><div><b>${esc(tr.country)}: <a href="${telHref(tr.number)}">${esc(tr.number)}</a></b><small>Local emergency number while you're on ${esc(tr.trip)}. ${esc(tr.note)}</small></div></section>` : ""}
      <section class="em-calls" aria-label="Who to call">${contacts.length ? contacts.map((c) => `<a class="em-call${c.primary ? " first" : ""}${c.phone ? "" : " nophone"}" ${c.phone ? `href="${telHref(c.phone)}"` : 'role="group"'}><span class="em-av">${icon(c.phone ? "phone" : "user")}</span><b>${esc(c.name)}</b><small>${esc([c.relation || c.p?.relation, c.phone || "no number yet"].filter(Boolean).join(" · "))}</small></a>`).join("") : ""}
        <button type="button" class="em-call add" data-act="em-edit" data-s="contacts"><span class="em-av">${icon("plus")}</span><b>${contacts.length ? "Change contacts" : "Add who to call"}</b><small>From People or typed in</small></button></section>
      ${g.length ? `<p class="em-gaps">${icon("info")} ${g.map(esc).join(" · ")}</p>` : ""}
      <div class="em-grid">
        ${section("Medical", m.allergies || m.conditions || (m.medicationIds || []).length || m.blood || m.notes ? `<dl class="prs-kv">${[["Blood type", m.blood], ["Allergies", m.allergies], ["Conditions", m.conditions], ["Medicines", [(m.medicationIds || []).map((id) => L.medication(id)).filter(Boolean).map((x) => [x.name, x.dose].filter(Boolean).join(" ")).join(", "), m.medsNote].filter(Boolean).join(". ")], ["Organ donor", m.donor], ["Doctor", m.providerId ? L.provider(m.providerId)?.name : ""], ["Notes", m.notes]].filter(([, v]) => v).map(([a, b]) => `<div><dt>${esc(a)}</dt><dd>${esc(b)}</dd></div>`).join("")}</dl>` : `<p class="hint">Optional: only what you'd want a helper to know. Kept in the medical group and never shared unless you tick it on a card.</p>`, { ico: "steth", action: edit("medical") })}
        ${section("Insurance and roadside", `${(e.insurance || []).length ? `<ul class="hq-list">${e.insurance.map((i) => `<li class="hq-row"><span class="rt"><b>${esc([INS[i.kind] || "Insurance", i.insurer].filter(Boolean).join(": "))}</b><span>${[i.phone ? `<a href="${telHref(i.phone)}">${esc(i.phone)}</a>` : "no number", i.policy4 ? `policy ending ${esc(i.policy4)}` : ""].filter(Boolean).join(" · ")}</span></span></li>`).join("")}</ul>` : `<p class="hint">Insurers and their claims numbers. Only the last four digits of a policy are kept.</p>`}
          ${e.vehicle?.provider || e.vehicle?.phone ? `<p class="em-road">${icon("car")} <b>${esc(e.vehicle.provider || "Roadside")}</b> ${e.vehicle.phone ? `<a href="${telHref(e.vehicle.phone)}">${esc(e.vehicle.phone)}</a>` : ""}${e.vehicle.member4 ? ` · membership ending ${esc(e.vehicle.member4)}` : ""}</p>` : ""}`, { ico: "shield", action: `${edit("insurance")} ${edit("vehicle", "Roadside")}` })}
        ${section("Where documents are kept", (e.docs || []).length ? `<ul class="hq-list">${e.docs.map((d) => `<li class="hq-row"><span class="rt"><b>${esc(L.doc(d.docId)?.title || "A document")}</b><span>${esc(d.where || "")}</span></span></li>`).join("")}</ul>` : `<p class="hint">Which documents matter and where the originals are. Files are never part of a card.</p>`, { ico: "file", action: edit("docs") })}
        ${section("Instructions for a helper", e.instructions ? `<p class="rv-txt">${esc(e.instructions).replace(/\n/g, "<br>")}</p>` : `<p class="hint">Pets, keys, who has access, anything you'd want someone to know.</p>`, { ico: "bulb", action: edit("instructions") })}
        ${section("Preparedness", `<ul class="cl-items em-check">${(e.checklist || []).map((x, i) => `<li><button type="button" class="cl-i${x.done ? " on" : ""}" data-act="em-tick" data-i="${i}" aria-pressed="${!!x.done}"><span class="box">${x.done ? icon("check") : ""}</span>${esc(x.text)}</button></li>`).join("")}</ul>
          <form class="em-add" data-form="em-add"><input name="t" maxlength="200" placeholder="Add an item" aria-label="Add a preparedness item"><button type="submit" class="btn sm">Add</button></form>`, { ico: "check", sub: `${(e.checklist || []).filter((x) => x.done).length} of ${(e.checklist || []).length}` })}
        ${tr?.emergency?.length ? section(`On ${tr.trip}`, `<ul class="hq-list">${tr.emergency.map((x) => `<li class="hq-row"><span class="rt"><b>${esc(x.name)}${x.role ? ` <small>${esc(x.role)}</small>` : ""}</b><span>${x.phone ? `<a href="${telHref(x.phone)}">${esc(x.phone)}</a>` : ""}</span></span></li>`).join("")}</ul>`, { ico: "plane", action: `<a class="linkbtn" href="#/trip?id=${encodeURIComponent(tr.tripId)}">Trip</a>` }) : ""}
      </div>
      <section class="card em-off"><div><b>${icon("download")} On this device for offline</b><small>${off ? `A copy of ${esc(off.parts.map((x) => CARD_PARTS[x]?.label.toLowerCase()).join(", "))} is kept in this browser until ${esc(shortDate(off.keepUntil))}.` : "Off. Switch on to keep contacts and instructions (and medical details only if you tick them on the card) in this browser for when there's no connection."}</small></div>
        ${off ? `<button type="button" class="btn sm ghost" data-act="em-offline-off">Remove from this device</button>` : `<button type="button" class="btn sm" data-act="em-offline-on">Keep a copy here</button>`}</section>
      ${saved ? "" : `<p class="hint small">Nothing is saved until you add something.</p>`}`;
  },
};

/* ── editing one section at a time ── */
R.panels["em-edit"] = (ctx, p) => {
  const st = ctx.state, e = p.rec, s = p.s;
  const people = list(st, "person").sort((a, b) => a.name.localeCompare(b.name));
  const opt = (items, val, label) => `<option value="">—</option>${items.map((x) => `<option value="${esc(x.id)}"${x.id === val ? " selected" : ""}>${esc(label(x))}</option>`).join("")}`;
  const title = { contacts: "Who to call", medical: "Medical details", insurance: "Insurance", vehicle: "Roadside assistance", docs: "Where documents are kept", instructions: "Instructions" }[s];
  let body = "";
  if (s === "contacts") body = `<ul class="em-rows">${(e.contacts || []).map((c, i) => `<li><select name="c.${i}.personId" aria-label="From People">${opt(people, c.personId, (x) => x.name)}</select><input name="c.${i}.name" value="${esc(c.name || "")}" placeholder="or a name"><input name="c.${i}.relation" value="${esc(c.relation || "")}" placeholder="Relation"><input name="c.${i}.phone" value="${esc(c.phone || "")}" placeholder="Phone" inputmode="tel"><label class="em-first"><input type="checkbox" name="c.${i}.primary"${c.primary ? " checked" : ""}>First</label></li>`).join("")}</ul><button type="button" class="btn sm" data-act="em-row" data-l="contacts">${icon("plus")}<span>Add a contact</span></button><p class="hint small">A number typed here wins over the one in People. Leave a row empty to remove it.</p>`;
  else if (s === "medical") { const m = e.medical || {}; const meds = list(st, "medication").filter((x) => !x.archived); body = `<div class="hq-fields"><label class="field"><span>Blood type</span><input name="m.blood" value="${esc(m.blood || "")}" maxlength="8"></label><label class="field"><span>Allergies</span><input name="m.allergies" value="${esc(m.allergies || "")}" maxlength="500"></label><label class="field"><span>Conditions a helper should know</span><input name="m.conditions" value="${esc(m.conditions || "")}" maxlength="500"></label>
      ${meds.length ? `<fieldset class="field"><legend>Medicines from your records</legend>${meds.map((x) => `<label class="em-med"><input type="checkbox" name="m.med" value="${esc(x.id)}"${(m.medicationIds || []).includes(x.id) ? " checked" : ""}>${esc([x.name, x.dose].filter(Boolean).join(" "))}</label>`).join("")}</fieldset>` : ""}
      <label class="field"><span>Medicines (typed)</span><input name="m.medsNote" value="${esc(m.medsNote || "")}" maxlength="500"></label>
      <label class="field"><span>Doctor</span><select name="m.providerId">${opt(list(st, "provider"), m.providerId, (x) => x.name)}</select></label>
      <label class="field"><span>Organ donor</span><select name="m.donor"><option value="">Not said</option><option value="yes"${m.donor === "yes" ? " selected" : ""}>Yes</option><option value="no"${m.donor === "no" ? " selected" : ""}>No</option></select></label>
      <label class="field"><span>Notes</span><textarea name="m.notes" rows="3" maxlength="1000">${esc(m.notes || "")}</textarea></label></div>`; }
  else if (s === "insurance") body = `<ul class="em-rows">${(e.insurance || []).map((x, i) => `<li><select name="i.${i}.kind">${Object.entries(INS).map(([v, l]) => `<option value="${v}"${x.kind === v ? " selected" : ""}>${l}</option>`).join("")}</select><input name="i.${i}.insurer" value="${esc(x.insurer || "")}" placeholder="Insurer"><input name="i.${i}.phone" value="${esc(x.phone || "")}" placeholder="Claims phone" inputmode="tel"><input name="i.${i}.policy4" value="${esc(x.policy4 || "")}" placeholder="Last 4" maxlength="4" inputmode="numeric" pattern="\\d{0,4}"></li>`).join("")}</ul><button type="button" class="btn sm" data-act="em-row" data-l="insurance">${icon("plus")}<span>Add insurance</span></button><p class="hint small">Only the last four digits of a policy number. Full numbers stay on your documents.</p>`;
  else if (s === "vehicle") { const v = e.vehicle || {}; body = `<div class="hq-fields"><label class="field"><span>Provider</span><input name="v.provider" value="${esc(v.provider || "")}"></label><label class="field"><span>Phone</span><input name="v.phone" value="${esc(v.phone || "")}" inputmode="tel"></label><label class="field"><span>Membership (last 4)</span><input name="v.member4" value="${esc(v.member4 || "")}" maxlength="4" inputmode="numeric" pattern="\\d{0,4}"></label><label class="field"><span>Car</span><select name="v.assetId">${opt(list(st, "asset").filter((a) => a.type === "vehicle" || a.odometer != null || a.plate), v.assetId, (x) => x.name)}</select></label></div>`; }
  else if (s === "docs") body = `<ul class="em-rows">${(e.docs || []).map((d, i) => `<li><select name="d.${i}.docId" aria-label="Document">${opt(list(st, "doc"), d.docId, (x) => x.title)}</select><input name="d.${i}.where" value="${esc(d.where || "")}" placeholder="Where the original is kept"></li>`).join("")}</ul><button type="button" class="btn sm" data-act="em-row" data-l="docs">${icon("plus")}<span>Add a document</span></button>`;
  else if (s === "instructions") body = `<label class="field"><span>Instructions</span><textarea name="instructions" rows="8" maxlength="4000">${esc(e.instructions || "")}</textarea></label>`;
  return `<form class="qk rev em-form" data-form="em-save"><header><div><div class="eyebrow">Emergency</div><h2>${esc(title)}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>${body}<div class="med-acts"><button type="button" class="btn ghost" data-close>Cancel</button><button type="submit" class="btn primary">${icon("check")}<span>Save</span></button></div></form>`;
};
const readPanel = (f, p) => {
  const e = structuredClone(p.rec), v = (n) => f.elements[n]?.value?.trim() ?? "";
  const rows = (pre, keys, bools = []) => { const out = []; for (let i = 0; f.elements[`${pre}.${i}.${keys[0]}`]; i++) out.push(Object.fromEntries([...keys.map((k) => [k, v(`${pre}.${i}.${k}`)]), ...bools.map((k) => [k, !!f.elements[`${pre}.${i}.${k}`]?.checked])])); return out; };
  if (p.s === "contacts") e.contacts = rows("c", ["personId", "name", "relation", "phone"], ["primary"]).filter((c) => c.personId || c.name).map((c) => ({ ...c, personId: c.personId || undefined }));
  if (p.s === "medical") e.medical = { blood: v("m.blood"), allergies: v("m.allergies"), conditions: v("m.conditions"), medicationIds: [...f.querySelectorAll('input[name="m.med"]:checked')].map((x) => x.value), medsNote: v("m.medsNote"), providerId: v("m.providerId") || undefined, donor: v("m.donor"), notes: v("m.notes") };
  if (p.s === "insurance") e.insurance = rows("i", ["kind", "insurer", "phone", "policy4"]).filter((x) => x.insurer || x.phone).map((x) => ({ ...x, policy4: x.policy4.replace(/\D/g, "").slice(-4) }));
  if (p.s === "vehicle") e.vehicle = { provider: v("v.provider"), phone: v("v.phone"), member4: v("v.member4").replace(/\D/g, "").slice(-4), assetId: v("v.assetId") || undefined };
  if (p.s === "docs") e.docs = rows("d", ["docId", "where"]).filter((d) => d.docId || d.where).map((d) => ({ ...d, docId: d.docId || undefined }));
  if (p.s === "instructions") e.instructions = v("instructions");
  return e;
};
R.acts["em-edit"] = (el) => { const st = H.state(); H.openPanel({ kind: "em-edit", s: el.dataset.s, rec: structuredClone(recOf(st) || blank()) }); return false; };
R.acts["em-row"] = (el) => {
  const p = H.panel(); const f = document.querySelector("#paneldlg form.em-form"); if (!p || !f) return false;
  p.rec = readPanel(f, p);
  const l = el.dataset.l;
  p.rec[l] = [...(p.rec[l] || []), l === "insurance" ? { kind: "health" } : {}];
  H.refreshPanel();
  return false;
};
R.forms["em-save"] = (f) => {
  const p = H.panel(); if (!p) return false;
  const rec = readPanel(f, p);
  if (saveRecord("emergency", rec, { silent: true })) { H.closePanel(); H.toast("Saved"); refreshOffline(); }
  return false;
};
R.acts["em-tick"] = (el) => {
  const e = structuredClone(recOf(H.state()) || blank()); const i = Number(el.dataset.i);
  if (!e.checklist?.[i]) return false;
  e.checklist[i].done = !e.checklist[i].done;
  saveRecord("emergency", e, { silent: true });
  return false;
};
R.forms["em-add"] = (f) => { const t = f.elements.t.value.trim(); if (!t) return false; const e = structuredClone(recOf(H.state()) || blank()); e.checklist = [...(e.checklist || []), { text: t, done: false }]; saveRecord("emergency", e, { silent: true }); return false; };

/* ── the card: parts, preview, print, text, link ── */
function cardFor(p) {
  const st = H.state(), e = recOf(st) || blank();
  return buildCard(e, p.parts, lookups(st), { name: hqOf(st).profile?.name || "", travel: p.parts.travel === false ? null : travelNow(st, H.ctx().today) });
}
R.panels["em-card"] = (ctx, p) => {
  const c = cardFor(p);
  return `<div class="shr">
    <header class="rse-h"><div><div class="eyebrow">Emergency</div><h2>Emergency card</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <div class="shr-body">
      <div class="shr-opts">
        <p class="hint small">Tick what to include. The preview is exactly what's shared. Medical details start off; files are never included.</p>
        <div class="shr-parts">${Object.entries(CARD_PARTS).map(([k, x]) => `<label class="kx-tog"><input type="checkbox" role="switch" data-em-part="${k}"${(p.parts[k] ?? x.on) ? " checked" : ""}><i></i><span><b>${esc(x.label)}</b><small>${esc(x.hint)}</small></span></label>`).join("")}</div>
        <div class="shr-out">
          <span class="kxf-l">Send it yourself</span>
          <div class="shr-btns"><button type="button" class="btn sm" data-act="em-copy">${icon("copy")}<span>Copy as text</span></button><button type="button" class="btn sm" data-act="em-print">${icon("file")}<span>Print or PDF</span></button><button type="button" class="btn sm" data-act="em-keep">${icon("download")}<span>Keep on this device</span></button></div>
          <span class="kxf-l">Or a private link</span>
          <div class="shr-link">${segmented({ name: "em-days", value: String(p.days), options: [["1", "1 day"], ["7", "1 week"], ["30", "30 days"], ["90", "90 days"]], size: "sm" })}<button type="button" class="btn sm primary" data-act="em-link">${icon("link")}<span>Create link…</span></button></div>
          ${p.made ? `<div class="shr-made"><code>${esc(p.made.url)}</code><button type="button" class="btn xs" data-act="em-copylink">${icon("copy")}<span>Copy</span></button><small>Works until ${esc(shortDate(p.made.expiresAt.slice(0, 10)))}. Turn it off any time below.</small></div>` : ""}
          ${p.links?.length ? `<ul class="shr-links">${p.links.map((l) => `<li><span><b>${esc(l.label || "Emergency card")}</b><small>${esc([`made ${shortDate(l.createdAt.slice(0, 10))}`, l.expired ? "expired" : `until ${shortDate(l.expiresAt.slice(0, 10))}`, plural(l.views, "view"), l.parts.map((x) => CARD_PARTS[x]?.label).filter(Boolean).join(", ")].join(" · "))}</small></span>${!l.expired ? `<button type="button" class="btn xs danger ghost" data-act="em-revoke" data-id="${esc(l.id)}">Turn off</button>` : ""}</li>`).join("")}</ul>` : ""}
        </div>
      </div>
      <div class="shr-prev"><span class="kx-prev-l">Preview</span><div class="shr-doc">${cardBody(c)}</div></div>
    </div>
  </div>`;
};
document.addEventListener("change", (ev) => {
  const p = H?.panel?.();
  if (p?.kind !== "em-card") return;
  if (ev.target.dataset?.emPart) { p.parts[ev.target.dataset.emPart] = ev.target.checked; p.made = null; H.refreshPanel(); }
  else if (ev.target.name === "em-days") p.days = Number(ev.target.value);
});
const emLinks = async () => { try { const l = await H.api.listShares(); return (l?.shares || []).filter((x) => x.tripId === "emergency"); } catch { return []; } };
R.acts["em-share"] = async () => {
  const p = { kind: "em-card", parts: Object.fromEntries(Object.entries(CARD_PARTS).map(([k, x]) => [k, x.on])), days: 7, made: null, links: [] };
  H.openPanel(p);
  if (!H.state().explore) { p.links = await emLinks(); H.refreshPanel(); }
  return false;
};
R.acts["em-copy"] = async () => { try { await navigator.clipboard.writeText(cardText(cardFor(H.panel()))); H.toast("Copied: paste it into a message you send"); } catch { H.toast("Couldn't copy here: use Print instead"); } return false; };
R.acts["em-print"] = () => { const w = window.open("", "_blank", "noopener=no"); if (!w) { H.toast("Allow pop-ups to print"); return false; } w.document.write(shareHtml(cardFor(H.panel()))); w.document.close(); setTimeout(() => { try { w.print(); } catch { /* the reader prints */ } }, 300); return false; };
R.acts["em-link"] = async () => {
  const p = H.panel(); if (!p) return false;
  if (H.state().explore) { H.toast("Sample data can't be shared"); return false; }
  const c = cardFor(p);
  if (!confirm(`Create a private link to this emergency card for ${p.days === 1 ? "1 day" : `${p.days} days`}? Anyone you give it to can open it until then, or until you turn it off. It shows only what's in the preview${c.parts.includes("medical") ? ", including the medical details you ticked" : ""}.`)) return false;
  try {
    const r = await H.api.createShare({ tripId: "emergency", copy: c, days: p.days, label: "Emergency card", confirm: true });
    p.made = { url: `${location.origin}${r.path}`, expiresAt: r.expiresAt };
    p.links = await emLinks();
    H.refreshPanel();
  } catch (err) { H.toast(err?.message || "Couldn't make the link"); }
  return false;
};
R.acts["em-copylink"] = async () => { try { await navigator.clipboard.writeText(H.panel().made.url); H.toast("Link copied"); } catch { H.toast("Select the link and copy it"); } return false; };
R.acts["em-revoke"] = async (el) => { const p = H.panel(); try { await H.api.revokeShare(el.dataset.id); p.links = await emLinks(); p.made = null; H.refreshPanel(); H.toast("Link turned off"); } catch (err) { H.toast(err?.message || "Couldn't turn it off"); } return false; };

/* ── the offline copy (opt-in, this browser only, expires) ── */
function writeOffline(parts) {
  const st = H.state();
  const c = buildCard(recOf(st) || blank(), parts, lookups(st), { name: hqOf(st).profile?.name || "" });
  const until = new Date(); until.setDate(until.getDate() + OFF_DAYS);
  try { localStorage.setItem(OFF_KEY, JSON.stringify({ ...c, savedAt: new Date().toISOString(), keepUntil: until.toISOString().slice(0, 10) })); return true; } catch { return false; }
}
function refreshOffline() { try { const o = JSON.parse(localStorage.getItem(OFF_KEY) || "null"); if (o && !H.state().explore) writeOffline(Object.fromEntries(Object.keys(CARD_PARTS).map((k) => [k, o.parts.includes(k)]))); } catch { /* nothing kept */ } }
R.acts["em-offline-on"] = () => {
  if (H.state().explore) { H.toast("Sample data isn't kept on this device"); return false; }
  if (!confirm(`Keep your emergency contacts and instructions in this browser for ${OFF_DAYS} days, for use without a connection? Medical details aren't included unless you choose them on the card. "Sign out and clear this browser" removes it.`)) return false;
  if (writeOffline({ contacts: true, instructions: true, medical: false, insurance: false, vehicle: false, documents: false })) H.toast(`Kept on this device for ${OFF_DAYS} days`);
  H.render();
  return false;
};
R.acts["em-keep"] = () => {
  const p = H.panel(); if (!p) return false;
  if (H.state().explore) { H.toast("Sample data isn't kept on this device"); return false; }
  const parts = Object.fromEntries(Object.entries(CARD_PARTS).map(([k, x]) => [k, p.parts[k] ?? x.on]));
  if (!confirm(`Keep this card (${Object.entries(parts).filter(([, v]) => v).map(([k]) => CARD_PARTS[k].label.toLowerCase()).join(", ")}) in this browser for ${OFF_DAYS} days, for use without a connection?`)) return false;
  if (writeOffline(parts)) H.toast(`Kept on this device for ${OFF_DAYS} days`);
  return false;
};
R.acts["em-offline-off"] = () => { try { localStorage.removeItem(OFF_KEY); } catch { /* already gone */ } H.toast("Removed from this device"); H.render(); return false; };
