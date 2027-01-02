// Exploring sample data keeps changes in the tab: saveHQ applies a settings change in memory and sends nothing,
// js/store.js refuses /api/hq as a backstop along with Health goals and routines, preferences, notifications, share
// links, Inbox and Google Calendar writes, Ask Ash is paused (it answers from real records), and no sample (demo_) id
// ever reaches the stored settings, from the page or on the server. Sign-in, keys and connections still go through.
// Leaving sample mode reloads everything.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { initHQ, saveHQ } from "../js/hq/registry.js";
import { cleanHQ, withoutSamples } from "../js/hq/records.js";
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
    assert.deepEqual(sent, cleanHQ(withoutSamples(state.hq)), "what's sent is the page's settings without sample references");
    assert.equal(state.hq.travel.mode?.tripId, "demo_tr1", "the page keeps them until it reloads (in first-run sample mode, what you pinned still shows)");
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

test("withoutSamples leaves settings without sample ids exactly as they were", () => {
  const hq = cleanHQ({ ...withRefs(cleanHQ({})), travel: { mode: { tripId: "tr_1", since: DAY } } });
  const clean = withoutSamples(cleanHQ({ ...hq, actions: { snooze: { "att:time:t_1:Call the bank": "2027-01-05" }, dismiss: {}, mute: {} }, wealth: { ...hq.wealth, dismissed: {}, imports: [], mappings: {} } }));
  assert.deepEqual(cleanHQ(clean), clean);
  assert.deepEqual(withoutSamples(cleanHQ({})), cleanHQ({}));
  assert.equal(cleanHQ(withoutSamples(hq)).travel.mode.tripId, "tr_1");
  assert.deepEqual(withoutSamples(["demo_a", "a_demo_b", "x", { id: "demo_c" }, { id: "d" }]), ["a_demo_b", "x", { id: "d" }]);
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

test("exploring also keeps Health goals and routines, preferences, notifications, share links and the Inbox unchanged; sign-in, keys and connections still go through", async () => {
  const sent = [];
  const prevFetch = globalThis.fetch;
  globalThis.fetch = async (path, opts) => { sent.push([opts?.method || "GET", String(path)]); return { status: 200, ok: true, json: async () => ({ ok: true }) }; };
  const { api, sampleGuard, uploadDocFile, restoreDocsArchive } = await import("../js/store.js");
  const refused = {
    // Health goals and routines, preferences, notification settings and actions, share links, rules on older items
    putGoals: () => api.putGoals({}), putPlan: () => api.putPlan(null), putGrooming: () => api.putGrooming({}), putTiers: () => api.putTiers({}),
    putPrefs: () => api.putPrefs({ dayStart: 4 }), putNotifSettings: () => api.putNotifSettings({}),
    notifRead: () => api.notifRead(["n1"]), notifDismiss: () => api.notifDismiss(["n1"]), notifSnooze: () => api.notifSnooze(["n1"]),
    createShare: () => api.createShare({}), revokeShare: () => api.revokeShare("sh1"), backfillRule: () => api.backfillRule("ru1", 30),
    // automation that acts on real data, a rule waiting for your OK, the bin, the Specular HQ sync (Sprint 12)
    automationApply: () => api.automationApply("categorize", "k", [0]), automationUndo: () => api.automationUndo("al1"),
    automationRun: () => api.automationRun("autopilot", true), decideRule: () => api.decideRule("ru1", "approve"),
    restoreBin: () => api.restoreBin("task:t1"), ecoSync: () => api.ecoSync(),
  };
  const notSaved = { uploadDocFile: () => uploadDocFile({ name: "x.pdf" }), restoreDocsArchive: () => restoreDocsArchive(new Uint8Array(1)), putItem: () => api.putItem("task", { id: "t1" }) };
  const inbox = {
    mailDo: () => api.mailDo("th1", "archive"), mailCats: () => api.mailCats("th1", ["travel"], []), mailHandled: () => api.mailHandled("th1", true),
    putDraft: () => api.putDraft({ id: "d1" }), deleteDraft: () => api.deleteDraft("d1"), sendMail: () => api.sendMail("d1"),
    resolveSend: () => api.resolveSend("d1", true), reclassifyMail: () => api.reclassifyMail(), checkSent: () => api.checkSent("d1"),
  };
  const calendar = {
    gcalCreate: () => api.gcalCreate({ conn: "c1", cal: "primary", event: { title: "Lunch" } }), gcalRsvp: () => api.gcalRsvp("ev1", "accepted"),
    gcalOccurrence: () => api.gcalOccurrence({ id: "ev1", date: "2027-01-05", action: "skip" }),
  };
  const ask = { ask: () => api.ask([{ role: "user", text: "What's due today?" }]), askLogClear: () => api.askLogClear() };
  const allowed = {
    // account and device matters, and things that change nothing
    changePassword: () => api.changePassword("a", "b"), secPolicy: () => api.secPolicy({}), createToken: () => api.createToken("Shortcut"),
    putFoodApis: () => api.putFoodApis({}), putConnection: () => api.putConnection("c1", {}), syncConnection: () => api.syncConnection("c1"),
    pushSubscribe: () => api.pushSubscribe({}), testRule: () => api.testRule({}, 30), testMailRule: () => api.testMailRule({}),
    notifCheck: () => api.notifCheck(), state: () => api.settings(),
    // reads: which calendars there are, guests' busy times, Ask Ash's usage and record
    gcals: () => api.gcals(), gcalFreeBusy: () => api.gcalFreeBusy(["a@example.com"], "2027-01-05", "2027-01-06"),
    askUsage: () => api.askUsage(), askLog: () => api.askLog(),
  };
  try {
    sampleGuard.on = true;
    for (const [name, go] of Object.entries(refused)) await assert.rejects(go, (e) => e.sample === true && /this change stays in this tab and isn't saved/.test(e.message), name);
    for (const [name, go] of Object.entries(notSaved)) await assert.rejects(go, (e) => e.sample === true && /nothing was saved/.test(e.message), name);
    for (const [name, go] of Object.entries(inbox)) await assert.rejects(go, (e) => e.sample === true && /your Inbox isn't changed and nothing is sent/.test(e.message), name);
    for (const [name, go] of Object.entries(calendar)) await assert.rejects(go, (e) => e.sample === true && /nothing is added to Google Calendar and no one is invited/.test(e.message), name);
    for (const [name, go] of Object.entries(ask)) await assert.rejects(go, (e) => e.sample === true && /^Ask Ash is paused while you explore sample data: it answers from your real records\./.test(e.message), name);
    assert.deepEqual(sent, [], "none of them left the page");
    for (const [name, go] of Object.entries(allowed)) { const n = sent.length; await go(); assert.equal(sent.length, n + 1, `${name} still goes through`); }
    sampleGuard.on = false;
    sent.length = 0;
    const again = [...Object.values(refused), ...Object.values(inbox), ...Object.values(calendar), ...Object.values(ask), notSaved.putItem];
    for (const go of again) await go();
    assert.equal(sent.length, again.length, "all sent again once you're back");
  } finally { sampleGuard.on = false; globalThis.fetch = prevFetch; }
});

test("the page reports a refused change honestly: a toast, not an alert, and never “Saved”", async () => {
  const app = await readFile(join(root, "js/app.js"), "utf8");
  assert.match(app, /function failed\(err\) \{\s*if \(err\?\.sample\) \{ toast\(err\.message\); return; \}/, "a refusal is a toast, not an alert");
  assert.match(app, /if \(err\.sample\) \{ toast\("You're exploring sample data, so that stays in this tab and isn't saved\."\); return "sample"; \}/);
  assert.match(app, /const sample = state\.explore && !SAVES_WHILE_EXPLORING\.has\(section\);\s*el\.textContent = sample \? "Kept in this tab, not saved \(sample data\)" : msg;/, "no “Saved” while exploring");
  assert.match(app, /const SAVES_WHILE_EXPLORING = new Set\(\["#sec-food", "#sec-security"\]\);/, "only keys and the password save while exploring");
  assert.match(app, /offline\(err\) \|\| err\.signedOut \|\| err\.sample\) \{ saving\.waiting\.push\(w\)/, "a change to your own data made before exploring waits until you're back");
  const inbox = await readFile(join(root, "js/hq/inboxview.js"), "utf8");
  assert.match(inbox, /if \(failed && !change\) \{/, "categorising that didn't happen doesn't say Sorted");
  assert.match(inbox, /catch \(e\) \{ if \(e\.sample\) \{ H\.toast\(e\.message\); return false; \}/, "a draft kept on the server isn't called discarded");
  assert.match(inbox, /ctx\.state\.explore \? `<p class="hint" role="note">You're exploring sample data, but this is your real mail\./);
});

test("Ask Ash is paused while exploring, and Google calendars aren't offered for a sample event", async () => {
  globalThis.document ??= { addEventListener() {} }; // askview listens for its record opening; nothing else is needed
  const { R } = await import("../js/hq/registry.js");
  const { loadGcals, writableCals } = await import("../js/hq/gcalview.js");
  await import("../js/hq/askview.js");
  const calls = [];
  const accounts = [{ id: "c1", account: "me@example.com", writable: true, calendars: [{ id: "primary", name: "Personal", writable: true, on: true }] }];
  const api = new Proxy({}, { get: (_, k) => (...a) => { calls.push(k); return Promise.resolve(k === "gcals" ? { accounts } : {}); } });
  for (const explore of [true, false]) {
    const state = { explore, hq: cleanHQ({ ai: { on: true, allow: { time: true } } }), items: {} };
    initHQ({ state: () => state, render() {}, ctx: () => ({ page: "ask", state }), api });
    calls.length = 0;
    const ctx = { state, page: "ask", today: DAY, params: {} };
    const html = R.pages.ask.render(ctx);
    R.pages.ask.mount({ querySelector: () => null }, ctx);
    await loadGcals(true);
    if (explore) {
      assert.match(html, /Ask Ash is paused while you explore/);
      assert.match(html, /Ash answers from your real records, and you're looking at sample data/);
      assert.doesNotMatch(html, /data-form="ask"|data-form="ask-set"|data-ask-log/, "no question box, settings or record while exploring");
      assert.deepEqual(calls.filter((k) => k.startsWith("ask")), [], "nothing about Ask Ash is asked for");
      assert.deepEqual(writableCals(), [], "a sample event stays in Ash HQ");
    } else {
      assert.match(html, /data-form="ask"/, "with your own data you can ask");
      assert.ok(calls.includes("askUsage"), "and this month's use is shown");
      assert.equal(writableCals().length, 1, "and your Google calendar is offered");
    }
  }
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
  assert.match(app, /async function refresh\(\) \{[^]{0,300}sampleGuard\.on = exploring\(\);\s*const \[s, st, notifs, notifySettings\]/, "the guard is on before refresh writes anything");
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
