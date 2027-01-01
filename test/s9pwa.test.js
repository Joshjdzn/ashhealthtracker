// Sprint 09: a session that ends mid-edit keeps the change instead of leaving for the sign-in page, and the page
// registers the network and sign-in recovery it needs. (The full flow is checked in a browser; see the report.)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("a 401 on a save is handed to the page (which keeps the change); reads with nothing unsaved still go to sign-in", async () => {
  globalThis.location = { href: "/" };
  const calls = [];
  globalThis.fetch = async (path, opts) => { calls.push([opts?.method || "GET", path]); return { status: 401, ok: false, json: async () => ({}) }; };
  const { api, setAuthLostHandler } = await import("../js/store.js");
  let asked = null;
  setAuthLostHandler(({ write }) => { asked = write; return write; }); // the page keeps writes, not idle reads
  await assert.rejects(() => api.putHQ({}), (e) => e.signedOut === true && e.message === "Signed out");
  assert.equal(asked, true);
  assert.equal(location.href, "/", "stayed on the page");
  await assert.rejects(() => api.automation(), (e) => !e.signedOut);
  assert.equal(asked, false);
  assert.equal(location.href, "/login", "a read with nothing unsaved goes to sign-in as before");
});

test("the page keeps signed-out and offline saves, shows the state, and recovers", async () => {
  const app = await readFile(new URL("../js/app.js", import.meta.url), "utf8");
  assert.match(app, /if \(err\.signedOut\) \{[\s\S]{0,200}saving\.waiting\.push/, "a signed-out save waits like an offline one");
  assert.match(app, /offline\(err\) \|\| err\.signedOut/, "retrying keeps it waiting while still signed out");
  assert.match(app, /addEventListener\("online"/); assert.match(app, /addEventListener\("offline"/);
  assert.match(app, /Sign in again/);
  assert.match(app, /beforeunload/, "leaving with unsent changes still asks");
});
