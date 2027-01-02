/* ──────────────────────────────────────────────────────────────────────────
   Sprint 10 §30, built in Sprint 11 Milestone A: the Emergency Centre (pure,
   tested in test/s11emergency.test.js).
   One record (kind `emergency`, medical group) holds who to call, the
   medical facts you choose to keep there, insurance and roadside numbers
   (last four digits only), where your important documents are kept,
   instructions for someone helping you, and a preparedness checklist.

   An emergency card is a copy of the parts you tick, built here, previewed
   byte for byte, and shared the same way trip shares are: a private link
   that expires and can be revoked (server/app.mjs /api/shares), a printout
   or text you send yourself. Nothing is shared until you make it; medical
   details are off until you tick them; document files are never in a card
   (only where the originals are kept). Ash HQ never contacts anyone or any
   emergency service by itself: phone numbers are links you tap.
   ────────────────────────────────────────────────────────────────────────── */

export const CARD_PARTS = {
  contacts: { label: "Who to call", on: true, hint: "Names, how they're related, phone numbers" },
  instructions: { label: "Instructions", on: true, hint: "What you want a helper to know" },
  medical: { label: "Medical details", on: false, hint: "Allergies, conditions, medicines, blood type, your doctor" },
  insurance: { label: "Insurance", on: false, hint: "Insurers, phone numbers, last four digits of policies" },
  vehicle: { label: "Roadside assistance", on: false, hint: "Provider and phone number" },
  documents: { label: "Where documents are kept", on: false, hint: "Which documents and where the originals are. Never the files." },
};

/** The preparedness checklist a new Emergency Centre starts with (yours to change). */
export const PREP_DEFAULTS = [
  "Two people who can be called, with working numbers",
  "Medicines and allergies written down",
  "Copies of ID kept somewhere other than the originals",
  "Insurance phone numbers saved",
  "Spare key with someone you trust",
  "A charged power bank and a torch at home",
  "Water and food for three days",
  "A plan for pets or plants if you're away unexpectedly",
];

const clip = (s, n = 200) => String(s ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n);
const arr = (v, max, f) => (Array.isArray(v) ? v.slice(0, max).map(f).filter(Boolean) : []);
const phoneOk = (p) => /^[+\d][\d\s().-]{2,30}$/.test(String(p || "").trim());

/** What's missing from the centre, in plain words (never a score). → [text] */
export function gaps(e = {}, { today } = {}) {
  const out = [];
  const reachable = (e.contacts || []).filter((c) => phoneOk(c.phone));
  if (reachable.length < 2) out.push(reachable.length ? "Only one contact has a phone number" : "No contact with a phone number yet");
  if (!(e.medical?.allergies || e.medical?.conditions || (e.medical?.medicationIds || []).length || e.medical?.notes)) out.push("No medical details chosen (optional)");
  if (!(e.insurance || []).some((i) => phoneOk(i.phone))) out.push("No insurance phone number");
  if (!e.instructions) out.push("No instructions for a helper");
  const todo = (e.checklist || []).filter((x) => !x.done).length;
  if (todo) out.push(`${todo} preparedness item${todo === 1 ? "" : "s"} not done`);
  return out;
}

/**
 * The card: a frozen copy of the parts chosen. lookups: { person(id), medication(id), provider(id), doc(id), asset(id) }
 * turn references into the words on the card. → { v: 1, kind: "emergency", title, parts, …sections }
 */
export function buildCard(e = {}, parts = {}, lookups = {}, { name = "", travel = null } = {}) {
  const on = (k) => (parts[k] ?? CARD_PARTS[k].on) === true;
  const L = { person: () => null, medication: () => null, provider: () => null, doc: () => null, asset: () => null, ...lookups };
  const card = { v: 1, kind: "emergency", title: name ? `Emergency card: ${clip(name, 60)}` : "Emergency card", parts: Object.keys(CARD_PARTS).filter(on) };
  if (on("contacts")) card.contacts = (e.contacts || []).map((c) => { const p = c.personId ? L.person(c.personId) : null; return { name: clip(c.name || p?.name, 80), relation: clip(c.relation || p?.relation, 60), phone: phoneOk(c.phone || p?.phone) ? clip(c.phone || p?.phone, 32) : "", note: clip(c.note, 160), primary: !!c.primary }; }).filter((c) => c.name).sort((a, b) => Number(b.primary) - Number(a.primary));
  if (on("instructions")) card.instructions = clip(e.instructions, 2000);
  if (on("medical") && e.medical) {
    const m = e.medical;
    card.medical = { blood: clip(m.blood, 8), allergies: clip(m.allergies, 400), conditions: clip(m.conditions, 400), medicines: (m.medicationIds || []).map((id) => L.medication(id)).filter(Boolean).map((x) => clip([x.name, x.dose].filter(Boolean).join(" "), 120)), medsNote: clip(m.medsNote, 300), donor: m.donor === "yes" ? "yes" : m.donor === "no" ? "no" : "", doctor: (() => { const p = m.providerId ? L.provider(m.providerId) : null; return p ? clip([p.name, p.phone].filter(Boolean).join(" · "), 120) : ""; })(), notes: clip(m.notes, 600) };
  }
  if (on("insurance")) card.insurance = (e.insurance || []).map((i) => ({ kind: clip(i.kind, 20), insurer: clip(i.insurer, 100), policy4: /^\d{1,4}$/.test(i.policy4 || "") ? i.policy4 : "", phone: phoneOk(i.phone) ? clip(i.phone, 32) : "" })).filter((i) => i.insurer || i.phone);
  if (on("vehicle") && e.vehicle && (e.vehicle.provider || e.vehicle.phone)) { const a = e.vehicle.assetId ? L.asset(e.vehicle.assetId) : null; card.vehicle = { provider: clip(e.vehicle.provider, 100), phone: phoneOk(e.vehicle.phone) ? clip(e.vehicle.phone, 32) : "", member4: /^\d{1,4}$/.test(e.vehicle.member4 || "") ? e.vehicle.member4 : "", car: clip(a ? [a.name, a.plate].filter(Boolean).join(" · ") : "", 100) }; }
  if (on("documents")) card.documents = (e.docs || []).map((d) => { const doc = d.docId ? L.doc(d.docId) : null; return doc || d.where ? { title: clip(doc?.title || "A document", 100), where: clip(d.where, 160) } : null; }).filter(Boolean);
  if (travel) card.travel = { trip: clip(travel.trip, 100), country: clip(travel.country, 60), number: /^[\d ]{2,8}$/.test(travel.number || "") ? travel.number : "", note: clip(travel.note, 200) };
  return card;
}

/** The server's check of a card someone is about to publish (the same limits, nothing extra). */
export function cleanCard(p) {
  if (!p || typeof p !== "object" || p.v !== 1 || p.kind !== "emergency") return null;
  const parts = arr(p.parts, 10, (x) => (CARD_PARTS[x] ? x : null));
  const out = { v: 1, kind: "emergency", title: clip(p.title, 120) || "Emergency card", parts };
  if (parts.includes("contacts")) out.contacts = arr(p.contacts, 20, (c) => (c?.name ? { name: clip(c.name, 80), relation: clip(c.relation, 60), phone: phoneOk(c.phone) ? clip(c.phone, 32) : "", note: clip(c.note, 160), primary: c.primary === true } : null));
  if (parts.includes("instructions")) out.instructions = clip(p.instructions, 2000);
  if (parts.includes("medical") && p.medical) out.medical = { blood: clip(p.medical.blood, 8), allergies: clip(p.medical.allergies, 400), conditions: clip(p.medical.conditions, 400), medicines: arr(p.medical.medicines, 30, (x) => clip(x, 120)), medsNote: clip(p.medical.medsNote, 300), donor: ["yes", "no"].includes(p.medical.donor) ? p.medical.donor : "", doctor: clip(p.medical.doctor, 120), notes: clip(p.medical.notes, 600) };
  if (parts.includes("insurance")) out.insurance = arr(p.insurance, 12, (i) => ({ kind: clip(i?.kind, 20), insurer: clip(i?.insurer, 100), policy4: /^\d{1,4}$/.test(i?.policy4 || "") ? i.policy4 : "", phone: phoneOk(i?.phone) ? clip(i.phone, 32) : "" }));
  if (parts.includes("vehicle") && p.vehicle) out.vehicle = { provider: clip(p.vehicle.provider, 100), phone: phoneOk(p.vehicle.phone) ? clip(p.vehicle.phone, 32) : "", member4: /^\d{1,4}$/.test(p.vehicle.member4 || "") ? p.vehicle.member4 : "", car: clip(p.vehicle.car, 100) };
  if (parts.includes("documents")) out.documents = arr(p.documents, 20, (d) => (d?.title ? { title: clip(d.title, 100), where: clip(d.where, 160) } : null));
  if (p.travel) out.travel = { trip: clip(p.travel.trip, 100), country: clip(p.travel.country, 60), number: /^[\d ]{2,8}$/.test(p.travel.number || "") ? p.travel.number : "", note: clip(p.travel.note, 200) };
  return out;
}

const E = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const tel = (p) => `<a href="tel:${E(String(p).replace(/[^\d+]/g, ""))}">${E(p)}</a>`;

/** The card as an escaped HTML fragment: the preview, the printout and the body of the link's page. */
export function cardBody(p) {
  const h = [`<div class="sh-h"><h1>${E(p.title)}</h1><p>If you're helping: call the first person on this list. This card doesn't contact anyone by itself.</p></div>`];
  if (p.travel?.number) h.push(`<section><h2>Local emergency number</h2><p><b>${tel(p.travel.number)}</b>${p.travel.country ? ` in ${E(p.travel.country)}` : ""}${p.travel.trip ? ` (travelling: ${E(p.travel.trip)})` : ""}</p>${p.travel.note ? `<p>${E(p.travel.note)}</p>` : ""}</section>`);
  if (p.contacts?.length) h.push(`<section><h2>Who to call</h2><ul>${p.contacts.map((c) => `<li><b>${E(c.name)}${c.primary ? " (first)" : ""}</b>${c.relation ? `<span>${E(c.relation)}</span>` : ""}${c.phone ? `<span>${tel(c.phone)}</span>` : ""}${c.note ? `<span>${E(c.note)}</span>` : ""}</li>`).join("")}</ul></section>`);
  if (p.instructions) h.push(`<section><h2>Instructions</h2><p>${E(p.instructions).replace(/\n/g, "<br>")}</p></section>`);
  if (p.medical) { const m = p.medical; const rows = [["Blood type", m.blood], ["Allergies", m.allergies], ["Conditions", m.conditions], ["Medicines", [m.medicines?.join(", "), m.medsNote].filter(Boolean).join(". ")], ["Organ donor", m.donor], ["Doctor", m.doctor], ["Notes", m.notes]].filter(([, v]) => v); if (rows.length) h.push(`<section><h2>Medical</h2><ul>${rows.map(([k, v]) => `<li><b>${E(k)}</b><span>${E(v)}</span></li>`).join("")}</ul></section>`); }
  if (p.insurance?.length) h.push(`<section><h2>Insurance</h2><ul>${p.insurance.map((i) => `<li><b>${E([i.kind, i.insurer].filter(Boolean).join(": "))}</b>${i.phone ? `<span>${tel(i.phone)}</span>` : ""}${i.policy4 ? `<span>Policy ending ${E(i.policy4)}</span>` : ""}</li>`).join("")}</ul></section>`);
  if (p.vehicle) h.push(`<section><h2>Roadside assistance</h2><ul><li><b>${E(p.vehicle.provider || "Roadside")}</b>${p.vehicle.phone ? `<span>${tel(p.vehicle.phone)}</span>` : ""}${p.vehicle.member4 ? `<span>Membership ending ${E(p.vehicle.member4)}</span>` : ""}${p.vehicle.car ? `<span>${E(p.vehicle.car)}</span>` : ""}</li></ul></section>`);
  if (p.documents?.length) h.push(`<section><h2>Where documents are kept</h2><ul>${p.documents.map((d) => `<li><b>${E(d.title)}</b>${d.where ? `<span>${E(d.where)}</span>` : ""}</li>`).join("")}</ul></section>`);
  return h.join("");
}

/** The card as plain text (to paste into a message you send yourself). */
export function cardText(p) {
  const L = [p.title, ""];
  if (p.travel?.number) L.push(`Local emergency number: ${p.travel.number}${p.travel.country ? ` (${p.travel.country})` : ""}`, "");
  if (p.contacts?.length) { L.push("Who to call:"); for (const c of p.contacts) L.push(`- ${c.name}${c.relation ? ` (${c.relation})` : ""}${c.phone ? `: ${c.phone}` : ""}`); L.push(""); }
  if (p.instructions) L.push("Instructions:", p.instructions, "");
  if (p.medical) { const m = p.medical; for (const [k, v] of [["Blood type", m.blood], ["Allergies", m.allergies], ["Conditions", m.conditions], ["Medicines", [m.medicines?.join(", "), m.medsNote].filter(Boolean).join(". ")], ["Doctor", m.doctor]]) if (v) L.push(`${k}: ${v}`); L.push(""); }
  if (p.insurance?.length) { L.push("Insurance:"); for (const i of p.insurance) L.push(`- ${[i.kind, i.insurer].filter(Boolean).join(": ")}${i.phone ? ` ${i.phone}` : ""}${i.policy4 ? ` (policy ending ${i.policy4})` : ""}`); L.push(""); }
  if (p.vehicle) L.push(`Roadside: ${p.vehicle.provider || ""} ${p.vehicle.phone || ""}`.trim(), "");
  if (p.documents?.length) { L.push("Documents:"); for (const d of p.documents) L.push(`- ${d.title}${d.where ? `: ${d.where}` : ""}`); }
  return L.join("\n").trim();
}
