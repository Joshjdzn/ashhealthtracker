// The release policy's data safety: migrations are rehearsed on an isolated copy before a deploy (nothing lost, data
// readable, nothing rewritten without a new data format), the server checks again after its start-up migrations, and
// an empty store doesn't raise a false rehearsal alarm.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { openStore } from "../server/db.mjs";
import { createApp } from "../server/app.mjs";
import { MIGRATIONS, rehearseMigrations, idsOf, lostBetween, postMigrationCheck } from "../server/migrations.mjs";
import { DATA_FORMAT } from "../server/backup.mjs";
import { runPredeploy } from "../scripts/predeploy.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const TK = "t".repeat(48), SECRET = "s".repeat(32);
const quiet = { log: () => {} };
let dir;
before(async () => { dir = await mkdtemp(join(tmpdir(), "ash-ops-")); });
after(async () => { await rm(dir, { recursive: true, force: true }); });

// invented records, nothing real
const payload = () => ({
  days: { "2027-01-01": { manual: { water: 2000 } }, "2027-01-02": { manual: { water: 1500 } } },
  meta: { schema: 2 },
  items: { task: [{ id: "t_one", title: "Water the plants" }, { id: "t_two", title: "Return the library book" }] },
});
const scope = { metaKeys: ["schema"], itemKinds: ["task"] };
async function seeded(name) {
  const file = join(dir, `${name}.json`);
  const s = await openStore({ file });
  await s.restore(payload(), scope);
  await s.setMeta("dataFormat", DATA_FORMAT); // as a running server records it
  await s.close();
  return file;
}
const withMigration = async (m, fn) => { MIGRATIONS.push(m); try { return await fn(); } finally { MIGRATIONS.splice(MIGRATIONS.indexOf(m), 1); } };
const dropADay = { id: "test-drop", async run(s) { const { days } = await s.getAll(); delete days["2027-01-02"]; await s.replaceDays(days); } };
const rewriteADay = { id: "test-rewrite", async run(s) { const { days } = await s.getAll(); days["2027-01-01"] = { manual: { water: 2000, note: "moved" } }; await s.replaceDays(days); } };

test("the rehearsal passes when the migrations keep everything and rewrite nothing", async () => {
  const r = await rehearseMigrations(payload());
  assert.equal(r.ok, true, JSON.stringify(r.steps));
  assert.equal(r.records, 2);
  assert.equal(r.days, 2);
  assert.deepEqual(r.steps.map((s) => s.name), ["migrations ran on the copy", "every record and day kept", "data readable afterwards", "records rewritten only with a new data format"]);
});

test("the rehearsal catches a lost day, a failing migration, and a rewrite without a new data format", async () => {
  const lost = await rehearseMigrations(payload(), { migrations: [dropADay] });
  assert.equal(lost.ok, false);
  assert.deepEqual(lost.lost, ["days: 1"]);
  const thrown = await rehearseMigrations(payload(), { migrations: [{ id: "boom", run: async () => { throw new Error("broken step"); } }] });
  assert.equal(thrown.ok, false);
  assert.match(thrown.steps[0].detail, /broken step/);
  const rewrite = await rehearseMigrations(payload(), { migrations: [rewriteADay] });
  assert.equal(rewrite.ok, false);
  assert.match(rewrite.steps.at(-1).detail, /raise DATA_FORMAT/);
  const allowed = await rehearseMigrations(payload(), { migrations: [rewriteADay], formatRaised: true });
  assert.equal(allowed.ok, true, "a rewrite is fine when the data format is raised (a pre-migration copy is kept for good)");
  for (const r of [lost, thrown, rewrite]) assert.doesNotMatch(JSON.stringify(r), /Water the plants|library book|t_one|t_two/, "counts and kinds only");
});

test("counting what's lost names kinds and counts, never ids", () => {
  const a = idsOf(payload());
  const p = payload(); p.items.task.pop(); delete p.days["2027-01-01"];
  assert.deepEqual(lostBetween(a, idsOf(p)), ["task: 1 record", "days: 1"]);
  assert.deepEqual(postMigrationCheck(a, idsOf(payload())), { ok: true, lost: [], records: 2, days: 2 });
  const c = postMigrationCheck(a, idsOf(payload()), new Set(["auth", "passkeys", "hq"]), new Set(["hq"]));
  assert.equal(c.ok, false, "a migration that drops sign-in settings is caught");
  assert.deepEqual(c.lost, ["settings: auth, passkeys"], "names only, never values");
});

test("the deployment gate rehearses the migrations on a copy and blocks a deploy that would lose data, leaving production as it was", async () => {
  const file = await seeded("gate");
  const env = { DATA_FILE: file, TOKEN_KEY: TK, SESSION_SECRET: SECRET, RAILWAY_GIT_COMMIT_SHA: "abcdef1234567" };
  const ok = await runPredeploy({ env, root, log: quiet });
  assert.equal(ok.code, 0, JSON.stringify(ok));
  assert.ok(ok.steps.some((s) => s.name === "migrations rehearsed on an isolated copy" && s.ok));

  const blocked = await withMigration(dropADay, () => runPredeploy({ env, root, log: quiet }));
  assert.equal(blocked.code, 1);
  assert.match(blocked.why, /migration rehearsal failed: every record and day kept/);
  const rewrite = await withMigration(rewriteADay, () => runPredeploy({ env, root, log: quiet }));
  assert.equal(rewrite.code, 1, "a rewrite without a new data format is refused");
  assert.match(rewrite.why, /DATA_FORMAT/);

  const s = await openStore({ file });
  const d = await s.dump();
  assert.deepEqual(Object.keys(d.days).sort(), ["2027-01-01", "2027-01-02"], "the migration ran on the copy, never on production");
  assert.deepEqual(d.days["2027-01-01"], { manual: { water: 2000 } });
  const runs = (await s.getMeta("backupRuns")) || [];
  assert.ok(runs.some((r) => r.kind === "predeploy" && !r.ok && /migration rehearsal/.test(r.label)), "the blocked deploy is recorded");
  // with a raised data format the same rewrite may go ahead (and the copy before it is kept for good)
  await s.setMeta("dataFormat", DATA_FORMAT - 1);
  await s.close();
  const raised = await withMigration(rewriteADay, () => runPredeploy({ env, root, log: quiet }));
  assert.equal(raised.code, 0, JSON.stringify(raised));
  assert.equal(raised.premigration, true);
});

test("after its start-up migrations the server records that everything is still there, or alerts when it isn't", async () => {
  const file = await seeded("boot");
  const start = async () => {
    const store = await openStore({ file });
    const app = await createApp({ store, root, secret: SECRET, tokenKey: TK, backupSchedule: false, notifySchedule: false, feedSchedule: false, connSchedule: false, jobSchedule: false, version: "feedface0001" });
    const runs = (await store.getMeta("backupRuns")) || [];
    await app.shutdown?.();
    await store.close?.();
    return runs.filter((r) => r.kind === "postdeploy");
  };
  const good = await start();
  assert.equal(good[0].ok, true);
  assert.match(good[0].label, /every record, day and setting is still there \(2 records, 2 days\)/);
  const bad = await withMigration(dropADay, start);
  assert.equal(bad[0].ok, false);
  assert.match(bad[0].label, /some data is missing \(days: 1\)/);
  const dropAuth = { id: "test-drop-security", async run(s) { await s.setMeta("security", null); } };
  const locked = await withMigration(dropAuth, start);
  assert.equal(locked[0].ok, false);
  assert.match(locked[0].label, /settings: security/, "losing the sign-in and security settings is caught, by name only");
  assert.match(bad[0].label, /Nothing was changed back automatically/);
});

test("an empty store passes the recovery rehearsal and records no start-up check", async () => {
  const store = await openStore({ file: join(dir, "empty.json") });
  const app = await createApp({ store, root, secret: SECRET, tokenKey: TK, backupSchedule: false, notifySchedule: false, feedSchedule: false, connSchedule: false, jobSchedule: false });
  assert.equal(((await store.getMeta("backupRuns")) || []).filter((r) => r.kind === "postdeploy").length, 0);
  await new Promise((r) => app.listen(0, r));
  const base = `http://localhost:${app.address().port}`;
  const r = await (await fetch(`${base}/api/protect/rehearse`, { method: "POST", headers: { origin: base, "content-type": "application/json" }, body: "{}" })).json();
  assert.equal(r.ok, true, JSON.stringify(r.steps));
  await app.shutdown?.();
  await store.close?.();
});

test("isolated mode: a restored copy refuses every outside request, runs no schedules and says so", async () => {
  const { isolate, unisolate, isIsolated, ISOLATED_MESSAGE } = await import("../server/isolation.mjs");
  const { safeRequest } = await import("../server/netguard.mjs");
  assert.equal(isIsolated({ ASH_ISOLATED: "1" }), true);
  assert.equal(isIsolated({}), false);
  const realFetch = globalThis.fetch;
  const warned = [];
  const opts = isolate({ log: { warn: (m) => warned.push(m) } });
  try {
    assert.deepEqual(opts, { notifySchedule: false, feedSchedule: false, connSchedule: false, jobSchedule: false, isolated: true });
    await assert.rejects(() => fetch("https://example.com/anything"), (e) => e.isolated && e.message === ISOLATED_MESSAGE);
    assert.match(warned[0], /refused an outside request to example\.com/);
    let asked = false;
    await assert.rejects(() => safeRequest("https://example.com/feed.ics", { requestImpl: () => { asked = true; } }), (e) => e.isolated);
    assert.equal(asked, false, "netguard refuses before any connection");
    const store = await openStore({ file: join(dir, "isolated.json") });
    const app = await createApp({ store, root, secret: SECRET, tokenKey: TK, backupSchedule: false, ...opts });
    await new Promise((r) => app.listen(0, r));
    const port = app.address().port;
    const st = await (await realFetch(`http://localhost:${port}/api/state`)).json();
    assert.equal(st.isolated, true, "the page is told, so it shows the banner");
    const sys = await (await realFetch(`http://localhost:${port}/api/system/check`)).json();
    assert.equal(sys.jobs?.scheduler ?? false, false, "no automation jobs");
    await app.shutdown?.();
    await store.close?.();
  } finally { unisolate(realFetch); }
  assert.equal(globalThis.fetch, realFetch);
});

test("the release secret scan finds keys, tokens, credentialed addresses and forbidden files, never printing them", async () => {
  const { scanText, scanNames } = await import("../scripts/release.mjs");
  // invented values, assembled at run time so this file never holds one whole
  const fake = {
    gh: ["gh", "p_", "A".repeat(36)].join(""),
    ant: ["sk-", "ant-", "api03-", "x".repeat(30)].join(""),
    aws: ["AK", "IA", "ABCDEFGHIJKLMNOP"].join(""),
    pg: ["postgres", "://ash:", "n0tAr3alPassw0rd", "@db.example-host.net:5432/ash"].join(""),
    pem: ["-----BEGIN ", "PRIVATE KEY-----"].join(""),
  };
  for (const [k, v] of Object.entries(fake)) {
    const found = scanText("x.mjs", `const a = 1;\nconst b = "${v}";\n`);
    assert.equal(found.length, 1, k);
    assert.equal(found[0].line, 2);
    assert.doesNotMatch(JSON.stringify(found), new RegExp(v.slice(6, 16).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), "only where and what, never the value");
  }
  assert.equal(scanText("x.mjs", `const b = "${fake.gh}"; // release-scan: synthetic`).length, 0, "a marked fixture is allowed");
  assert.equal(scanText("x.mjs", "postgres://user:password@localhost:5432/db").length, 0, "a local test database isn't a secret");
  assert.equal(scanText("x.mjs", "DATABASE_URL = ${{Postgres.DATABASE_URL}}").length, 0);
  assert.deepEqual(scanText("notes.md", "Dinner with Riley on Friday\nriley's bike", ["Riley"]).map((x) => x.line), [1], "private words: whole word, exact case");
  const names = scanNames([".env", ".env.example", "data/local.json", "backups/x.json.gz", "kit/recovery-kit.txt", "ASH_HQ_SPRINT_13_REVIEW.zip", "server/app.mjs", "certs/site.pem"]);
  assert.deepEqual(names.map((x) => x.file), [".env", "data/local.json", "backups/x.json.gz", "kit/recovery-kit.txt", "ASH_HQ_SPRINT_13_REVIEW.zip", "certs/site.pem"]);
});

test("/healthz/version answers with the short commit only", async () => {
  const store = await openStore({ file: join(dir, "version.json") });
  const app = await createApp({ store, root, secret: SECRET, tokenKey: TK, requireAuth: true, password: "a long enough password", backupSchedule: false, notifySchedule: false, feedSchedule: false, connSchedule: false, jobSchedule: false, version: "0123456789abcdef0123" });
  await new Promise((r) => app.listen(0, r));
  const base = `http://localhost:${app.address().port}`;
  const r = await fetch(`${base}/healthz/version`);
  assert.equal(r.status, 200, "public, like /healthz");
  assert.equal(await r.text(), "0123456789ab");
  assert.equal(await (await fetch(`${base}/healthz`)).text(), "ok");
  await app.shutdown?.();
  await store.close?.();
});

test("a failure that repeats is one history entry with a count, so retries can't push the history out", async () => {
  const { createProtect } = await import("../server/protect.mjs");
  const { createBackups } = await import("../server/backup.mjs");
  const { createVault } = await import("../server/vault.mjs");
  const store = await openStore({ file: join(dir, "repeats.json") });
  let t = Date.parse("2027-01-10T12:00:00Z");
  const protect = createProtect({ store, backups: createBackups({ store, now: () => t }), vault: createVault({ tokenKey: TK, secret: SECRET }), now: () => t });
  await protect.record({ kind: "verify", ok: true, label: "Newest backup verified" });
  for (let i = 0; i < 20; i++) { t += 600_000; await protect.record({ kind: "backup", ok: false, alert: false, label: "A backup failed: the database didn't answer" }); }
  await protect.record({ kind: "backup", ok: false, alert: false, label: "A backup failed: disk full" });
  const runs = await store.getMeta("backupRuns");
  assert.equal(runs.length, 3);
  assert.equal(runs[1].repeats, 20);
  assert.ok(Date.parse(runs[1].at) > Date.parse(runs[1].firstAt));
  assert.equal(runs[0].repeats, undefined, "a different failure is its own entry");
  assert.equal(runs[2].label, "Newest backup verified");
  await store.close();
});

test("a failed release shows each failing test with its assertion and location, not just its name", async () => {
  const { failureSummary } = await import("../scripts/release.mjs");
  const out = ["TAP version 13", "ok 1 - passes", "not ok 2 - fails with a message", "  ---", "  duration_ms: 0.5", "  location: '/x/f.test.mjs:4:1'",
    "  failureType: 'testCodeFailure'", "  error: |-", "    an empty log isn't backed up", "  expected: 2", "  actual: 1", "  stack: |-", "    at TestContext.<anonymous> (file:///x/f.test.mjs:4:30)",
    "    at Test.run (node:internal/test_runner/test:1054:7)", "  ...", "ok 3 - later", "not ok 4 - skipped one # SKIP", "# tests 3", "# pass 2", "# fail 1"].join("\n");
  const s = failureSummary(out);
  assert.match(s, /not ok 2 - fails with a message/);
  assert.match(s, /an empty log isn't backed up/);
  assert.match(s, /location: '\/x\/f\.test\.mjs:4:1'/);
  assert.match(s, /expected: 2/);
  assert.doesNotMatch(s, /Test\.run|TestContext/, "no stack frames");
  assert.doesNotMatch(s, /later|skipped one/);
  assert.match(s, /# fail 1$/);
});
