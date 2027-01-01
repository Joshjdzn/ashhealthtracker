// Exploring sample data keeps Ash HQ settings in the tab: saveHQ applies a change in memory and sends nothing,
// js/store.js refuses /api/hq as a backstop, and no sample (demo_) id ever reaches the stored settings, from
// the page or on the server. Leaving sample mode reloads the real settings.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { initHQ, saveHQ } from "../js/hq/registry.js";
import { cleanHQ, dropSampleRefs } from "../js/hq/records.js";
import { openStore } from "../server/db.mjs";
import { createApp } from "../server/app.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const DAY = "2027-01-01";

/** Settings that name sample records in every way the app builds them, next to the same things for real records. */
const withRefs = (base) => ({
  ...base,
  overview: { ...base.overview, arrange: "grid" },
  travel: { mode: { tripId: "demo_tr1", since: DAY } },
  actions: { snooze: { "att:time:demo_t1:Call the bank": "2027-01-05", "att:time:t_1:Call the bank": "2027-01-05", "stale:a_1,demo_a2:2027-01": "2027-01-05" }, dismiss: {}, mute: {} },
  wealth: {
    ...base.wealth,
    dismissed: { "sub:demo_s1": DAY, "sub:s_1": DAY },
    imports: [{ id: "im_1", file: "sample.csv", accountId: "demo_a1" }, { id: "im_2", file: "bank.csv", accountId: "a_1" }],
    mappings: { "date|amount": { name: "Sample bank", accountId: "demo_a1", map: { date: 0, amount: 1 } } },
  },
  mail: { ...base.mail, rules: [{ id: "r_demo", name: "Demo day", on: true, when: { subject: "demo_ day" }, then: { add: ["travel"] } }] },
});

/** A page for saveHQ to run in: what it sends, commits and draws is counted. */
function page(state) {
  const seen = { put: [], commit: 0, deliver: 0, render: 0 };
  initHQ({
    state: () => state,
    render: () => { seen.render += 1; },
    commit: async (send) => { seen.commit += 1; seen.render += 1; await send(); return "saved"; },
    deliver: async (send) => { seen.deliver += 1; await send(); return "saved"; },
    api: { putHQ: async (hq) => { seen.put.push(structuredClone(hq)); return { ok: true, hq }; } },
  });
  return seen;
}

test("exploring: a settings change applies in this tab only, is never sent, and keeps its sample ids locally", async () => {
  const real = cleanHQ({});
  const state = { explore: true, demo: true, hq: real };
  const seen = page(state);
  const how = await saveHQ(withRefs(real));
  assert.equal(how, "sample");
  assert.equal(seen.put.length, 0, "nothing sent");
  assert.equal(seen.commit + seen.deliver, 0, "nothing queued to send either");
  assert.equal(seen.render, 1, "the change is drawn");
  assert.equal(state.hq.overview.arrange, "grid", "applied in memory");
  assert.equal(state.hq.travel.mode.tripId, "demo_tr1", "Travel Mode on a sample trip works while exploring");
  assert.equal(real.overview.arrange, "depts", "the settings loaded from the server are left as they were");
  // autosave while typing (the scenarios page): kept without a redraw, still not sent
  assert.equal(await saveHQ({ ...state.hq, time: { ...state.hq.time, hourValue: 80 } }, { quiet: true }), "sample");
  assert.equal(seen.render, 1);
  assert.equal(seen.put.length, 0);
  assert.equal(state.hq.time.hourValue, 80);
});

test("with your own data (and in first-run sample mode) settings are sent, without any reference to a sample record", async () => {
  for (const mode of [{ explore: false, demo: false }, { explore: false, demo: true }]) {
    const state = { ...mode, hq: cleanHQ({}) };
    const seen = page(state);
    assert.equal(await saveHQ(withRefs(state.hq)), "saved");
    assert.equal(seen.put.length, 1);
    const sent = seen.put[0];
    assert.doesNotMatch(JSON.stringify(sent), /(^|[^\w])demo_[\w-]/, "no sample id sent");
    assert.deepEqual(state.hq, sent, "the page holds what was sent");
    assert.equal(sent.overview.arrange, "grid", "the change itself is kept");
    assert.equal(sent.travel.mode, null, "Travel Mode on a sample trip is not kept");
    assert.deepEqual(Object.keys(sent.actions.snooze), ["att:time:t_1:Call the bank"]);
    assert.deepEqual(sent.wealth.dismissed, { "sub:s_1": DAY });
    assert.deepEqual(sent.wealth.imports.map((x) => x.id), ["im_2"]);
    assert.equal(sent.wealth.mappings["date|amount"].accountId, undefined, "a remembered bank format keeps its columns but not the sample account");
    assert.equal(sent.wealth.mappings["date|amount"].map.amount, 1);
    assert.equal(sent.mail.rules[0]?.when.subject, "demo_ day", "words you typed are kept");
  }
  // quiet saves go through deliver (no redraw), same cleaning
  const state = { explore: false, demo: false, hq: cleanHQ({}) };
  const seen = page(state);
  await saveHQ(withRefs(state.hq), { quiet: true });
  assert.equal(seen.deliver, 1);
  assert.equal(seen.render, 0);
});

test("dropSampleRefs leaves settings without sample ids exactly as they were", () => {
  const hq = cleanHQ({ ...withRefs(cleanHQ({})), travel: { mode: { tripId: "tr_1", since: DAY } } });
  const clean = dropSampleRefs(cleanHQ({ ...hq, actions: { snooze: { "att:time:t_1:Call the bank": "2027-01-05" }, dismiss: {}, mute: {} }, wealth: { ...hq.wealth, dismissed: {}, imports: [], mappings: {} } }));
  assert.deepEqual(cleanHQ(clean), clean);
  assert.deepEqual(dropSampleRefs(cleanHQ({})), cleanHQ({}));
  assert.equal(cleanHQ(dropSampleRefs(hq)).travel.mode.tripId, "tr_1");
  assert.deepEqual(dropSampleRefs(["demo_a", "a_demo_b", "x", { id: "demo_c" }, { id: "d" }]), ["a_demo_b", "x", { id: "d" }]);
});

test("the network guard refuses /api/hq while exploring, before anything leaves the page", async () => {
  const sent = [];
  const prevFetch = globalThis.fetch;
  globalThis.fetch = async (path, opts) => { sent.push([opts?.method || "GET", path]); return { status: 200, ok: true, json: async () => ({ ok: true }) }; };
  try {
    const { api, sampleGuard, sampleBlocked } = await import("../js/store.js");
    assert.equal(sampleBlocked("PUT", "/api/hq"), true);
    assert.equal(sampleBlocked("GET", "/api/state"), false);
    sampleGuard.on = true;
    await assert.rejects(() => api.putHQ(cleanHQ({})), (e) => e.sample === true);
    assert.equal(sent.length, 0, "refused before fetch");
    sampleGuard.on = false;
    await api.putHQ(cleanHQ({}));
    assert.deepEqual(sent, [["PUT", "/api/hq"]], "sent once you're back");
  } finally { globalThis.fetch = prevFetch; }
});

test("nothing writes settings but saveHQ; leaving sample mode reloads them from the server", async () => {
  const files = [];
  const walk = async (d) => { for (const e of await readdir(join(root, d), { withFileTypes: true })) { const p = `${d}/${e.name}`; if (e.isDirectory()) await walk(p); else if (p.endsWith(".js")) files.push(p); } };
  await walk("js");
  const direct = [];
  for (const f of files) {
    if (f === "js/store.js" || f === "js/hq/registry.js") continue;
    const src = await readFile(join(root, f), "utf8");
    if (/\bputHQ\s*\(|["'`]\/api\/hq["'`]/.test(src)) direct.push(f);
  }
  assert.deepEqual(direct, [], "settings go through saveHQ (js/hq/registry.js), which knows about sample mode");
  const app = await readFile(join(root, "js/app.js"), "utf8");
  assert.match(app, /"demo-clear": async \(\) => \{\s*if \(state\.explore\) \{ setExploring\(false\); await refresh\(\);/, "Back to my data reloads everything, settings included");
  assert.match(app, /sampleGuard\.on = explore;/);
});

/* ── the server: stored settings never hold a sample id, whatever is sent ── */
const PASSWORD = "a long scratch password";
let dir, server, base, cookie = "";
before(async () => {
  dir = await mkdtemp(join(tmpdir(), "ash-samplehq-"));
  const store = await openStore({ file: join(dir, "data.json") });
  server = await createApp({ store, root, password: PASSWORD, secret: "s".repeat(32), requireAuth: true, backupSchedule: false });
  await new Promise((r) => server.listen(0, r));
  base = `http://localhost:${server.address().port}`;
  const r = await fetch(`${base}/login`, { method: "POST", body: `password=${encodeURIComponent(PASSWORD)}`, redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded" } });
  cookie = r.headers.get("set-cookie").split(";")[0];
});
after(async () => {
  await server.shutdown();
  await rm(dir, { recursive: true, force: true });
});

test("PUT /api/hq stores settings without sample ids, even from a page that sent them", async () => {
  const call = async (method, path, body) => {
    const res = await fetch(`${base}${path}`, { method, headers: { cookie, ...(body === undefined ? {} : { "content-type": "application/json" }) }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  const r = await call("PUT", "/api/hq", withRefs(cleanHQ({})));
  assert.equal(r.status, 200);
  const stored = (await call("GET", "/api/state")).body.hq;
  assert.doesNotMatch(JSON.stringify(stored), /(^|[^\w])demo_[\w-]/);
  assert.equal(stored.overview.arrange, "grid");
  assert.equal(stored.travel.mode, null);
  assert.deepEqual(stored.wealth.dismissed, { "sub:s_1": DAY });
  assert.equal(stored.mail.rules[0]?.when.subject, "demo_ day");
});
