// Sprint 05.1: refinements. The briefing's email section names real senders and opens the right conversation.
import { test } from "node:test";
import assert from "node:assert/strict";
import { morningBriefing, senderName, threadHref } from "../js/hq/briefing.js";
import { summarizeThread, parseAddress } from "../js/hq/mail.js";

const D = "2027-01-06";

test("the email section names the sender of a real thread, never [object Object]", () => {
  // a thread built the way the mail store builds it: from is { name, email }
  const msg = { id: "m1", threadId: "c1234abcd:t-dinner", acct: "c1234abcd", date: "2027-01-05T18:00:00Z", from: parseAddress("Sam Rivera <sam.rivera@mail.example>"),
    to: [parseAddress("me@mail.example")], subject: "Dinner Saturday?", text: "Are you free on Saturday? Let me know by Thursday.", snippet: "Are you free on Saturday?", labels: ["INBOX"], inbox: true, attachments: [] };
  const t = summarizeThread([msg], { me: new Set(["me@mail.example"]) });
  assert.equal(typeof t.from, "object", "the stored sender is an object");
  assert.ok(t.needsReply, "a question from a person needs a reply");
  const mail = { accounts: [{ id: "c1234abcd" }], counts: { cats: { action: 1 } }, needsReply: [t] };
  const sec = morningBriefing({ today: D, nowMin: 8 * 60, hq: {}, days: {}, mail }).find((s) => s.id === "mail");
  assert.equal(sec.status, "ok");
  assert.equal(sec.items[0].text, "Sam Rivera: Dinner Saturday?");
  assert.doesNotMatch(JSON.stringify(sec), /\[object Object\]/);
  // the link opens that conversation: the Inbox reads `t`
  const href = new URL(sec.items[0].href.replace("#/inbox", "https://x/inbox"));
  assert.equal(href.searchParams.get("t"), "c1234abcd:t-dinner");
  assert.equal(sec.items[0].href, threadHref("c1234abcd:t-dinner"));
});

test("senders read well whatever shape they arrive in", () => {
  assert.equal(senderName({ name: "Priya Shah", email: "priya@mail.example" }), "Priya Shah");
  assert.equal(senderName({ name: "", email: "alerts@bank.example" }), "alerts@bank.example");
  assert.equal(senderName({ email: "  " }), "Someone");
  assert.equal(senderName("Sam Rivera <sam@mail.example>"), "Sam Rivera");
  assert.equal(senderName('"Rivera, Sam" <sam@mail.example>'), "Rivera, Sam");
  assert.equal(senderName("<sam@mail.example>"), "sam@mail.example");
  assert.equal(senderName(null), "Someone");
  assert.equal(threadHref("c1:a b"), "#/inbox?t=c1%3Aa%20b");
});
