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

/* Short class names in the newer pages kept colliding with older Health styles (.cf, .gw, .rf, .ib).
   A class the newer markup uses that only the older stylesheets define must be a deliberate, shared one. */
import { readFileSync } from "node:fs";
test("newer pages don't borrow class names that older stylesheets define for something else", () => {
  const defs = (f) => new Set([...readFileSync(new URL(`../${f}`, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{/g)]
    .flatMap((m) => [...m[1].matchAll(/\.([a-zA-Z][\w-]*)/g)].map((x) => x[1])));
  const os = defs("css/os.css"), old = new Set([...defs("css/app.css"), ...defs("css/theme.css")]);
  const SHARED = new Set(["sub", "primary", "linkbtn", "linkish", "field", "actions", "in", "out", "hq-cols", "col", "hq-stats", "hq-stat", "hs-l", "hs-v",
    "card", "btn", "sm", "ghost", "hint", "small", "cardhead", "switch", "on", "x", "ph", "eyebrow", "formfoot", "inp", "tab", "tabs", "hq-chip", "srcchip", "empty", "nav", "i", "neg"]);
  const files = ["widgets.js", "briefingview.js", "captureview.js", "lifemapview.js", "planview.js", "cashflowview.js", "personalizeview.js", "ccgrid.js"];
  const bad = [];
  for (const f of files) {
    const s = readFileSync(new URL(`../js/hq/${f}`, import.meta.url), "utf8");
    for (const m of s.matchAll(/class="([^"$]*)/g)) for (const c of m[1].split(/\s+/)) if (/^[a-z][\w-]*$/.test(c) && old.has(c) && !os.has(c) && !SHARED.has(c)) bad.push(`${c} (${f})`);
  }
  assert.deepEqual([...new Set(bad)], [], "rename these, or add them to SHARED if the older style is meant");
});

/* ── Life Map: labels don't sit on each other ── */
import { buildMap, layoutMap, labelBox } from "../js/hq/lifemap.js";
test("an opened, crowded branch leaves every label readable and the areas where they were", () => {
  const goals = [];
  for (let i = 0; i < 7; i++) goals.push({ id: `g${i}`, title: `A rather long goal title number ${i}`, area: i < 5 ? "health" : "mind", status: "active", horizon: "year", measure: "milestones",
    milestones: [{ id: "a", title: "First step of this goal" }, { id: "b", title: "Second, longer milestone name", done: true }, { id: "c", title: "Third" }] });
  const habits = [{ id: "h1", title: "Walk after dinner", area: "health", kind: "check" }, { id: "h2", title: "Evening journal", area: "mind", kind: "check" }];
  const map = buildMap({ goals, habits, name: "You", today: "2027-01-06" });
  const closed = layoutMap(map, new Set());
  const all = new Set([...map.nodes.keys()].filter((id) => id !== "root"));
  const open = layoutMap(map, all);
  const at = (l, id) => l.nodes.find((n) => n.id === id);
  for (const a of map.root.children) assert.deepEqual([at(open, a).x, at(open, a).y], [at(closed, a).x, at(closed, a).y], `${a} stays put`);
  const hits = [];
  const ns = open.nodes.filter((n) => n.kind !== "root");
  for (let i = 0; i < ns.length; i++) for (let j = i + 1; j < ns.length; j++) {
    const a = ns[i], b = ns[j];
    if (a.parent === b.id || b.parent === a.id) continue;
    const A = labelBox(a), B = labelBox(b);
    if (Math.min(A.x1, B.x1) - Math.max(A.x0, B.x0) > 0 && Math.min(A.y1, B.y1) - Math.max(A.y0, B.y0) > 0) hits.push(`${a.label} / ${b.label}`);
  }
  assert.deepEqual(hits, []);
  assert.ok(open.nodes.length > 30, `the whole map is laid out (${open.nodes.length} nodes)`);
});
