// Sprint 11 A, the Emergency Centre (js/hq/emergency.js): the card carries only the parts ticked, medical details start
// off, documents are never files, policy numbers are last four digits only, the server's check drops anything else,
// phone numbers are links you tap (nothing calls anyone), and what's missing is said in words (never a score).
import { test } from "node:test";
import assert from "node:assert/strict";
import { CARD_PARTS, buildCard, cleanCard, cardBody, cardText, gaps } from "../js/hq/emergency.js";
import { cleanShare, shareBody, shareHtml } from "../js/hq/share.js";
import { cleanRecord } from "../js/hq/records.js";

const e = {
  contacts: [{ personId: "sam", phone: "+1 555 0142" }, { name: "Mom", relation: "Mother", phone: "+1 555 0177", primary: true }, { name: "No number" }],
  medical: { allergies: "Penicillin", medicationIds: ["m1"], providerId: "gp", blood: "O+" },
  insurance: [{ kind: "health", insurer: "Sample Health", phone: "+1 555 0190", policy4: "4821" }],
  vehicle: { provider: "Sample Roadside", phone: "+1 555 0199" },
  docs: [{ docId: "d1", where: "Desk drawer" }],
  instructions: "Spare key is with Sam.",
  checklist: [{ text: "A", done: true }, { text: "B" }],
};
const L = { person: (id) => (id === "sam" ? { name: "Sam Rivera", relation: "Friend" } : null), medication: () => ({ name: "Allergy tablet", dose: "10 mg" }), provider: () => ({ name: "Family Medicine", phone: "+1 555 0100" }), doc: () => ({ title: "Passport" }), asset: () => null };

test("emergency: a card carries only what's ticked, medical off by default, first contact first", () => {
  assert.equal(CARD_PARTS.medical.on, false);
  const c = buildCard(e, {}, L, { name: "Alex" });
  assert.deepEqual(c.parts, ["contacts", "instructions"]);
  assert.equal(c.medical, undefined);
  assert.equal(c.insurance, undefined);
  assert.deepEqual(c.contacts.map((x) => x.name), ["Mom", "Sam Rivera", "No number"]);
  assert.equal(c.contacts[1].relation, "Friend");
  const all = buildCard(e, { medical: true, insurance: true, vehicle: true, documents: true }, L);
  assert.deepEqual(all.medical.medicines, ["Allergy tablet 10 mg"]);
  assert.equal(all.medical.doctor, "Family Medicine · +1 555 0100");
  assert.deepEqual(all.documents, [{ title: "Passport", where: "Desk drawer" }]);
  assert.equal(all.insurance[0].policy4, "4821");
});

test("emergency: the server's check keeps the same limits and drops anything else", () => {
  const c = buildCard(e, { medical: true }, L);
  const sneaky = { ...c, file: "data:…", insurance: [{ insurer: "X", policy4: "1234567890" }], contacts: [...c.contacts, { name: "Evil", phone: "javascript:alert(1)" }] };
  const clean = cleanCard(sneaky);
  assert.equal(clean.file, undefined);
  assert.equal(clean.insurance, undefined, "insurance wasn't ticked, so it doesn't survive");
  assert.equal(clean.contacts.find((x) => x.name === "Evil").phone, "", "a non-number is dropped");
  assert.deepEqual(cleanShare(c), cleanCard(c), "trip shares and emergency cards share one door");
  assert.equal(cleanCard({ v: 1, kind: "trip" }), null);
  const withIns = cleanCard({ ...buildCard(e, { insurance: true }, L), insurance: [{ insurer: "X", policy4: "1234567890", phone: "+1 555 0100" }] });
  assert.equal(withIns.insurance[0].policy4, "", "only the last four digits are ever kept");
});

test("emergency: the card reads plainly, numbers are links, nothing calls anyone; gaps are words", () => {
  const c = buildCard(e, { medical: true }, L, { travel: { trip: "Athens", country: "Greece", number: "112" } });
  const html = cardBody(c);
  assert.match(html, /href="tel:\+15550177"/);
  assert.match(html, /<b><a href="tel:112">112<\/a><\/b> in Greece/);
  assert.match(html, /doesn't contact anyone by itself/);
  assert.equal(shareBody(c), html);
  assert.match(shareHtml(c), /selected emergency details only/);
  assert.ok(!/<script/i.test(shareHtml(c)));
  assert.match(cardText(c), /Local emergency number: 112 \(Greece\)/);
  const xss = cardBody(buildCard({ contacts: [{ name: "<img src=x onerror=alert(1)>", phone: "+1 555 0100" }] }, {}, L));
  assert.ok(!xss.includes("<img"));
  assert.deepEqual(gaps(e), ["1 preparedness item not done"]);
  assert.deepEqual(gaps({}), ["No contact with a phone number yet", "No medical details chosen (optional)", "No insurance phone number", "No instructions for a helper"]);
  // the record keeps only four digits of a policy, and refuses more
  const rec = cleanRecord("emergency", { id: "emergency", insurance: [{ kind: "car", insurer: "X", policy4: "98765" }] });
  assert.equal(rec.insurance[0].policy4, undefined);
});
