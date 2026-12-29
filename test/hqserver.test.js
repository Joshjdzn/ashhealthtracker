// Ash HQ on the server: records stored as items, HQ settings, and the off-site privacy rules.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { openStore } from "../server/db.mjs";
import { createApp } from "../server/app.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const PASSWORD = "a long scratch password";
let dir, server, base, cookie = "";

before(async () => {
  dir = await mkdtemp(join(tmpdir(), "ash-hq-"));
  const store = await openStore({ file: join(dir, "data.json") });
  server = await createApp({ store, root, password: PASSWORD, secret: "h".repeat(32), requireAuth: true, backupSchedule: false });
  await new Promise((r) => server.listen(0, r));
  base = `http://localhost:${server.address().port}`;
  const r = await fetch(`${base}/login`, { method: "POST", body: `password=${encodeURIComponent(PASSWORD)}`, redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded" } });
  cookie = r.headers.get("set-cookie").split(";")[0];
});
after(async () => {
  await new Promise((r) => server.close(r));
  await rm(dir, { recursive: true, force: true });
});
const call = async (method, path, body, headers = {}) => {
  const res = await fetch(`${base}${path}`, { method, headers: { cookie, ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => null) };
};

test("HQ records are checked and stored as items; a bad kind or record is refused; files under js/hq are served", async () => {
  assert.equal((await call("PUT", "/api/items/task/t_1", { id: "t_1", title: "Call the bank", status: "open" })).status, 200);
  assert.equal((await call("PUT", "/api/items/task/t_2", { id: "t_2", notes: "no title" })).status, 400);
  assert.notEqual((await call("PUT", "/api/items/nonsense/x_1", { id: "x_1", title: "x" })).status, 200);
  const st = (await call("GET", "/api/state")).body;
  assert.equal(st.library.tasks[0].title, "Call the bank");
  assert.ok(st.hq.time.categories.length, "HQ settings come back with defaults");
  assert.equal((await fetch(`${base}/js/hq/records.js`, { headers: { cookie } })).status, 200);
  assert.equal((await fetch(`${base}/js/hq/../../server/app.mjs`, { headers: { cookie } })).status, 404);
  assert.equal((await fetch(`${base}/server/app.mjs`, { headers: { cookie } })).status, 404);
});

test("the off-site backup link leaves private groups out unless allowed; restoring from it keeps what stayed on the server", async () => {
  await call("PATCH", "/api/days/2026-12-28", { weight: 180 });
  await call("PUT", "/api/items/journal/j_1", { id: "j_1", date: "2026-12-28", body: "private words" });
  await call("PUT", "/api/items/account/a_1", { id: "a_1", name: "Checking", type: "checking", balances: [{ date: "2026-12-28", amount: 1000 }] });
  await call("PUT", "/api/items/trip/tr_1", { id: "tr_1", name: "Lisbon" });
  await call("PUT", "/api/items/person/p_1", { id: "p_1", name: "Sam" });
  await call("PUT", "/api/items/decision/d_1", { id: "d_1", title: "Hire" });
  const hq = (await call("GET", "/api/state")).body.hq;
  assert.equal((await call("PUT", "/api/hq", { ...hq, wealth: { ...hq.wealth, currency: "EUR", budgets: [{ from: "2026-12-01", amounts: { Dining: 200 } }] } })).status, 200);
  const link = (await call("POST", "/api/backup-links", { name: "Google Sheet" })).body.token;
  const get = async () => (await fetch(`${base}/api/backup.json`, { headers: { authorization: `Bearer ${link}` } })).json();

  const doc = await get();
  for (const k of ["journals", "accounts", "trips", "persons", "decisions"]) assert.equal(doc.library[k], undefined, `${k} stay on the server`);
  assert.equal(doc.library.tasks.length, 1, "ordinary records go");
  assert.equal(doc.hq.wealth, undefined, "money settings stay too");
  assert.doesNotMatch(JSON.stringify(doc), /private words|Checking|Lisbon/);

  // allowing one group lets only that group out
  await call("PUT", "/api/hq", { ...(await call("GET", "/api/state")).body.hq, privacy: { offsite: { journal: true } } });
  const doc2 = await get();
  assert.equal(doc2.library.journals.length, 1);
  assert.equal(doc2.library.accounts, undefined);

  // a restore from the sheet's (filtered) copy doesn't remove or reset what the copy left out
  const r = await call("POST", "/api/restore", { password: PASSWORD, backup: doc });
  assert.equal(r.status, 200);
  const st = (await call("GET", "/api/state")).body;
  assert.equal(st.library.accounts.length, 1);
  assert.equal(st.library.journals.length, 1);
  assert.equal(st.hq.wealth.currency, "EUR");
  assert.equal(st.hq.wealth.budgets[0].amounts.Dining, 200);
});

test("your own backups on the server keep everything, private groups included", async () => {
  const taken = await call("POST", "/api/backups", {});
  assert.equal(taken.status, 200);
  const id = taken.body.status.snapshots[0]?.id;
  assert.ok(id, "a backup id came back");
  const doc = await (await fetch(`${base}/api/backups/${id}/download`, { headers: { cookie } })).json();
  for (const k of ["journals", "accounts", "trips", "persons", "decisions", "tasks"]) assert.equal(doc.library[k]?.length, 1, k);
  assert.equal(doc.hq.wealth.currency, "EUR");
});
