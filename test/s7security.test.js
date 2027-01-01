/* Sprint 07, milestone 34: security and privacy regression for Travel and Wealth, against the Sprint 06 architecture.
   (Session checks for every new route are covered by s6content's route sweep, which reads the routes from source.) */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { openStore } from "../server/db.mjs";
import { createApp } from "../server/app.mjs";
import { DATA_ITEMS, DATA_META } from "../server/backup.mjs";
import { SEALED_COLLS } from "../server/sealext.mjs";
import { KINDS, stripPrivate, cleanHQ } from "../js/hq/records.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const S7_KINDS = ["reservation", "place", "travelkit", "expense", "peer", "loan", "loyalty"];
let dir, file;
before(async () => { dir = await mkdtemp(join(tmpdir(), "ash-s7sec-")); file = join(dir, "data.json"); });
after(async () => { await rm(dir, { recursive: true, force: true }); });

test("every new Travel and Wealth kind is backed up, exported and in a privacy group kept out of off-site copies", () => {
  for (const k of S7_KINDS) {
    assert.ok(DATA_ITEMS.includes(k), `${k} is in backups`);
    assert.ok(["travel", "finance"].includes(KINDS[k].sensitive), `${k} has a privacy group`);
  }
  const doc = { library: Object.fromEntries(S7_KINDS.map((k) => [`${k}s`, [{ id: "x", name: "private" }]])), hq: cleanHQ({ wealth: { expected: [{ title: "Pay", date: "2027-01-05", amount: 10 }] } }) };
  const out = stripPrivate(doc, {});
  for (const k of S7_KINDS) assert.equal(out.library[`${k}s`], undefined, `${k} is left out of an off-site copy by default`);
  assert.equal(out.hq.wealth, undefined, "money settings (including expected income) too");
  assert.ok(out.omitted.includes("travel") && out.omitted.includes("finance"));
  assert.ok(!DATA_META.includes("shares"), "share links aren't in backups: a restore can't bring a revoked link back");
  assert.ok(SEALED_COLLS.includes("bin"), "Recently deleted is sealed at rest");
});

test("no route or tool can move money, trade, book or send on the owner's behalf", async () => {
  const files = (await readdir(join(root, "server"))).filter((f) => f.endsWith(".mjs"));
  const routes = [];
  for (const f of files) {
    const src = await readFile(join(root, "server", f), "utf8");
    for (const m of src.matchAll(/["'`](\/api\/[a-z0-9/_:-]+)["'`]/gi)) routes.push(m[1]);
  }
  const bad = routes.filter((p) => /\/(pay|payments?\/send|transfer|withdraw|trade|orders?|buy|sell|booking\/create|checkout)\b/i.test(p));
  assert.deepEqual(bad, [], "no money-moving or booking routes");
  const sf = await readFile(join(root, "server/simplefin.mjs"), "utf8").catch(() => "");
  if (sf) assert.ok(!/method:\s*["'](POST|PUT|DELETE)["']/.test(sf.replace(/\/\/.*$/gm, "")) || /claim/i.test(sf), "the bank connector only reads (claiming the access address is the one POST)");
});

test("a deleted Travel or Wealth record goes to Recently deleted sealed, comes back once, and its text isn't readable at rest", async () => {
  const store = await openStore({ file });
  const server = await createApp({ store, root, password: "", secret: "z".repeat(32), tokenKey: "s7-security-key-0123456789abcdef", requireAuth: false, backupSchedule: false, notifySchedule: false, feedSchedule: false, connSchedule: false });
  await new Promise((r) => server.listen(0, r));
  const base = `http://localhost:${server.address().port}`;
  const call = async (method, path, body) => { const r = await fetch(base + path, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, body: await r.json().catch(() => null) }; };
  try {
    const now = new Date().toISOString();
    assert.equal((await call("PUT", "/api/items/loan/ln1", { id: "ln1", name: "Loan to a friend: zebra-marker-771", dir: "lent", principal: 500, status: "active", createdAt: now, updatedAt: now })).status, 200);
    const del = await call("DELETE", "/api/items/loan/ln1");
    assert.equal(del.status, 200);
    assert.ok(del.body.bin, "it went to Recently deleted");
    await new Promise((r) => setTimeout(r, 450)); // the file store writes ext a moment after a change
    const raw = await readFile(`${file}.ext.json`, "utf8").catch(() => "");
    assert.ok(raw.length > 0);
    assert.ok(!raw.includes("zebra-marker-771"), "the deleted record is sealed in the bin");
    const bin = await call("GET", "/api/bin");
    assert.equal(bin.body.items.length, 1);
    assert.match(bin.body.items[0].label, /zebra-marker-771/, "shown to you, signed in");
    const key = bin.body.items[0].key;
    assert.equal((await call("POST", "/api/bin/restore", { key })).status, 200);
    assert.ok((await call("POST", "/api/bin/restore", { key })).status >= 400, "only once");
  } finally {
    await new Promise((r) => server.close(r)); await new Promise((r) => setTimeout(r, 300)); await store.close();
  }
});

test("a new HQ setting can't widen what leaves: calendar rules and money extras are cleaned", () => {
  const hq = cleanHQ({ calendar: { rules: [{ m: "<img src=x onerror=1>", c: "Meetings", extra: "x" }] }, wealth: { expected: [{ title: "x".repeat(500), date: "2027-01-01", amount: 1e12 }, { title: "ok", date: "bad", amount: 5 }] } });
  assert.deepEqual(Object.keys(hq.calendar.rules[0]).sort(), ["c", "m"], "unknown keys dropped (text is escaped where it's shown)");
  assert.equal(hq.wealth.expected.length, 0, "an absurd amount or a bad date is refused");
});
