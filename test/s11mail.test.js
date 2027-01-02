// Sprint 11 §8, Email Intelligence 2.0 (js/hq/mail.js): new categories (family and friends only from your People list),
// unsubscribe links parsed but never followed, priority with reasons and your own corrections, follow-ups, and newsletter
// groups whose unsubscribe is only ever a suggestion. Email is untrusted: nothing in it changes a setting or acts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { summarizeThread, unsubscribeOf, priorityOf, followUps, newsletterGroups, MAIL_CATS } from "../js/hq/mail.js";

const me = new Set(["me@example.com"]);
const msg = (o) => ({ id: o.id || "m1", threadId: o.t || "c00000001:t1", acct: "c00000001", date: o.date || "2027-01-08T10:00:00.000Z", from: { name: o.name || "", email: o.from }, to: [{ email: "me@example.com" }], subject: o.subject || "", text: o.text || "", snippet: "", labels: o.labels || ["INBOX"], inbox: true, sent: !!o.sent, attachments: [], list: !!o.list, unsub: o.unsub || null, listId: o.listId || "" });

test("mail: new categories, with family and friends only from your People list", () => {
  assert.ok(["family", "friends", "security", "subscriptions", "reservations", "admin"].every((id) => MAIL_CATS.some((c) => c.id === id)));
  const rel = new Map([["mom@example.net", { name: "Mom", types: ["family"] }], ["sam@example.org", { name: "Sam", types: ["best friend"] }]]);
  const fam = summarizeThread([msg({ from: "mom@example.net", subject: "Sunday lunch?", text: "Are you coming?" })], { me, rel });
  assert.ok(fam.cats.includes("family")); assert.match(fam.why.family[0], /Mom, family on your People list/);
  assert.ok(summarizeThread([msg({ from: "sam@example.org", subject: "hey" })], { me, rel }).cats.includes("friends"));
  assert.ok(!summarizeThread([msg({ from: "stranger@example.com", subject: "Family reunion" })], { me, rel }).cats.includes("family"), "words in an email never make someone family");
  assert.ok(summarizeThread([msg({ from: "no-reply@service.example", subject: "New sign-in to your account", text: "We noticed a new sign-in from Chrome" })], { me }).cats.includes("security"));
  const phish = summarizeThread([msg({ from: "no-reply@bad.example", subject: "Security alert", text: "Verify your account now or it will be suspended" })], { me });
  assert.ok(phish.cats.includes("spam") && !phish.cats.includes("security"), "phishing never counts as a security alert");
  assert.ok(summarizeThread([msg({ from: "billing@app.example", subject: "Your subscription renews on Feb 1" })], { me }).cats.includes("subscriptions"));
  assert.ok(summarizeThread([msg({ from: "hello@tables.example", subject: "Your reservation at Osteria is confirmed", text: "Table for 2 at 7pm" })], { me }).cats.includes("reservations"));
  assert.ok(summarizeThread([msg({ from: "notices@council.example", subject: "Your council tax bill" })], { me }).cats.includes("admin"));
});

test("mail: unsubscribe links are parsed (https and mailto only), never followed", () => {
  assert.deepEqual(unsubscribeOf("<https://news.example/u?x=1>, <mailto:leave@news.example>", "List-Unsubscribe=One-Click"), { url: "https://news.example/u?x=1", mailto: "mailto:leave@news.example", oneClick: true });
  assert.deepEqual(unsubscribeOf("<http://insecure.example/u>, <mailto:l@x.example>"), { url: null, mailto: "mailto:l@x.example", oneClick: false }, "plain http is never offered");
  assert.equal(unsubscribeOf("<javascript:alert(1)>"), null);
  assert.equal(unsubscribeOf(""), null);
  const t = summarizeThread([msg({ from: "news@letter.example", list: true, unsub: { url: "https://letter.example/u", mailto: null, oneClick: false }, listId: "<weekly.letter.example>", subject: "This week" })], { me });
  assert.deepEqual(t.unsub, { url: "https://letter.example/u", mailto: null, oneClick: false }); assert.equal(t.listId, "<weekly.letter.example>");
});

test("mail: priority says why, and your own call always wins", () => {
  const now = "2027-01-08T12:00:00.000Z";
  const base = { id: "c00000001:a", cats: ["personal"], senders: ["boss@work.example"], needsReply: true, deadlines: [{ phrase: "by Friday", date: "2027-01-09" }] };
  const p = priorityOf(base, { now });
  assert.equal(p.level, "high"); assert.ok(p.reasons.includes("Someone's waiting for your reply")); assert.ok(p.reasons.some((r) => /by Friday/.test(r)));
  assert.equal(priorityOf({ ...base, needsReply: false, deadlines: [] }, { now }).level, "normal");
  assert.deepEqual(priorityOf({ id: "c00000001:n", cats: ["newsletters"], senders: ["n@x.example"] }, { now }), { level: "low", reasons: ["Sorted as newsletters"] });
  assert.equal(priorityOf({ ...base, needsReply: false, deadlines: [] }, { now, muted: new Set(["boss@work.example"]) }).level, "low");
  assert.deepEqual(priorityOf(base, { now, prio: { "c00000001:a": "low" } }), { level: "low", reasons: ["You set this"] });
  assert.equal(priorityOf({ ...base, cats: ["spam"] }, { now }).level, "low");
});

test("mail: follow-ups in groups with reasons, and newsletters that only suggest leaving", () => {
  const now = "2027-01-10T12:00:00.000Z";
  const th = [
    { id: "1", subject: "Contract?", needsReply: true, why: { action: ["Sam asked something"] }, lastIn: "2027-01-09T09:00:00Z", cats: ["action"] },
    { id: "2", subject: "Quote", awaiting: true, lastOut: "2027-01-03T09:00:00Z", cats: ["awaiting"] },
    { id: "3", subject: "Photos", commit: "I'll send", lastOut: "2027-01-08T09:00:00Z", cats: ["personal"] },
    { id: "4", subject: "Dinner", lastIn: "2027-01-02T09:00:00Z", cats: ["personal"] },
    { id: "5", subject: "Sale!", lastIn: "2027-01-02T09:00:00Z", cats: ["personal", "low"] },
    { id: "6", subject: "Form", deadlines: [{ phrase: "by Jan 15", date: "2027-01-15" }, { phrase: "due the 15th", date: "2027-01-15" }, { phrase: "last week", date: "2027-01-01" }], cats: ["admin"] },
    { id: "7", subject: "Phish", needsReply: true, cats: ["spam"], spam: true },
  ];
  const f = followUps(th, now);
  assert.deepEqual([f.reply.map((x) => x.t.id), f.theirs.map((x) => x.t.id), f.promised.map((x) => x.t.id), f.deadlines.map((x) => x.date), f.unanswered.map((x) => x.t.id)], [["1"], ["2"], ["3"], ["2027-01-15"], ["4"]]);
  assert.equal(f.theirs[0].why, "You asked 7 days ago"); assert.equal(f.promised[0].why, "You wrote “I'll send”");
  const news = [1, 2, 3, 4].map((i) => ({ id: `n${i}`, cats: ["newsletters"], from: { name: "Weekly", email: "hi@weekly.example" }, unread: true, date: `2027-01-0${i}T08:00:00Z`, listId: "<w.example>", unsub: { url: "https://weekly.example/u" } }));
  const read = [{ id: "r1", cats: ["newsletters"], from: { name: "Daily", email: "d@daily.example" }, unread: false, date: "2027-01-05T08:00:00Z" }];
  const g = newsletterGroups([...news, ...read], now);
  assert.deepEqual(g.map((x) => [x.name, x.n30, x.unread, x.suggest]), [["Weekly", 4, 4, true], ["Daily", 1, 0, false]]);
  assert.equal(g[0].why, "4 in the last 30 days, none opened");
  assert.equal(newsletterGroups(news.map((t) => ({ ...t, unsub: null })), now)[0].suggest, false, "no unsubscribe link, no suggestion to leave");
});
