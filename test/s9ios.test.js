// Sprint 09 addendum: actions by address for Apple Shortcuts and Siri (#/do?a=…) only ever plan a change that one
// tap confirms, refuse bad input and unknown actions, and can't delete or send anything. The manifest offers
// shortcuts and a share target; the service worker and pages follow the rules above.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DO_ACTIONS } from "../js/hq/ios.js";
import { R } from "../js/hq/registry.js";

const today = "2027-01-01";
const st = { library: { habits: [
  { id: "h1", title: "Meditate", kind: "check" },
  { id: "h2", title: "Walk", kind: "check", log: { [today]: 1 } },
  { id: "h3", title: "Steps", kind: "count", link: "steps" },
] }, hq: {} };
const ctx = { state: st, today };
const plan = (a, p = {}) => DO_ACTIONS[a].plan(p, ctx);

test("each action plans a change with a title and a run step; bad input is refused with a reason", () => {
  assert.equal(plan("water", { ml: "250" }).title, "Log 250 ml of water");
  assert.equal(plan("water").title, "Log 250 ml of water", "a sensible default");
  assert.match(plan("water", { ml: "0" }).error, /1 to 3000/);
  assert.match(plan("water", { ml: "99999" }).error, /1 to 3000/);
  assert.match(plan("water", { ml: "abc" }).error, /1 to 3000/);
  assert.match(plan("weight", { lb: "lots" }).error, /number of pounds/);
  assert.equal(plan("weight", { lb: "162.4" }).title, "Log 162.4 lb");
  assert.match(plan("weight").detail, /check it and save/, "weight opens the log to check, never saves by itself");
  assert.match(plan("expense", { amount: "12.5", merchant: "Corner Cafe" }).title, /12\.50 at Corner Cafe/);
  assert.match(plan("expense", { amount: "-5" }).error, /number/);
  assert.match(plan("expense", { amount: "12" }).detail, /check and save/);
  assert.equal(plan("habit", { name: "meditate" }).title, "Mark Meditate done today");
  assert.match(plan("habit", { name: "Walk" }).error, /already done today/);
  assert.match(plan("habit", { name: "Steps" }).error, /from your records/, "a habit Ash fills from data can't be ticked by hand");
  assert.match(plan("habit", { name: "Nope" }).error, /No active habit/);
  assert.match(plan("capture").error, /Nothing to capture/);
  assert.equal(plan("task", { title: "x".repeat(500) }).title.length <= 220, true, "text is trimmed to the field's limit");
  for (const [k, d] of Object.entries(DO_ACTIONS)) { const p = d.plan({ ml: "100", lb: "150", amount: "3", text: "t", title: "t", name: "Meditate" }, ctx); assert.ok(p.error || typeof p.run === "function", k); }
});

test("nothing destructive is reachable by address, and the page needs a tap to confirm", () => {
  assert.deepEqual(Object.keys(DO_ACTIONS).sort(), ["capture", "expense", "food", "habit", "task", "water", "weight", "workout"]);
  const html = R.pages.do.render({ ...ctx, params: { a: "delete", id: "x" }, ui: {} });
  assert.match(html, /doesn(&#39;|')t know the action/);
  assert.ok(!html.includes('data-act="do-confirm"'), "no confirm button for an unknown action");
  const ok = R.pages.do.render({ ...ctx, params: { a: "water", ml: "300" }, ui: {} });
  assert.match(ok, /data-act="do-confirm"/); assert.match(ok, /Nothing changes until you confirm/);
});

test("the manifest offers home-screen shortcuts (pages only) and a share target that lands in review", async () => {
  const m = JSON.parse(await readFile(new URL("../manifest.webmanifest", import.meta.url), "utf8"));
  assert.equal(m.id, "/"); assert.equal(m.display, "standalone");
  assert.ok(m.shortcuts.length >= 3 && m.shortcuts.every((s) => /^\/#\/[a-z]+$/.test(s.url)), "shortcuts open pages, never actions");
  assert.deepEqual(m.share_target, { action: "/", method: "GET", params: { title: "share_title", text: "share_text", url: "share_url" } });
  const ios = await readFile(new URL("../js/hq/ios.js", import.meta.url), "utf8");
  assert.match(ios, /#\/do\?a=capture&text=/, "shared text becomes a capture to confirm");
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  assert.match(html, /viewport-fit=cover/); assert.match(html, /apple-mobile-web-app-capable/); assert.match(html, /apple-touch-icon/);
});
