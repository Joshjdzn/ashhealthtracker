// Sprint 11 §21: your own fields. Definitions are checked; values are shape-checked on every save (and never run),
// type-checked in the form; they're searched with the record, link to other records (and are unlinked when those
// go), refuse secrets where the kind does, survive a restore without their definition, and can be cleared on purpose.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { cleanHQ, cleanRecord, KINDS } from "../js/hq/records.js";
import { cleanFieldDefs, cleanCustom, valueFor, readValues, displayValue, keyFromLabel, fieldUsage, clearPlan, customHay } from "../js/hq/customfields.js";
import { linksOf, unlinkPatch } from "../js/hq/links.js";
import { openStore } from "../server/db.mjs";
import { createApp } from "../server/app.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

test("definitions are checked: keys, types, choices, refs, limits; none by default", () => {
  assert.deepEqual(cleanHQ({}).fields, {});
  const d = cleanFieldDefs({
    trip: [{ key: "seat", label: "Seat preference", type: "select", options: ["Aisle", "Window", "Aisle", ""] }, { key: "seat", label: "dup", type: "text" }, { key: "BAD", label: "x", type: "text" }, { key: "fn", label: "Run me", type: "script" }, { key: "nochoices", label: "x", type: "multi", options: [] }, { key: "buddy", label: "Travel buddy", type: "ref", ref: "person" }, { key: "budget", label: "Budget", type: "currency", cur: "eur" }],
    bridged: [{ key: "a", label: "A", type: "text" }], nope: [{ key: "a", label: "A", type: "text" }],
  }, Object.keys(KINDS));
  assert.deepEqual(Object.keys(d), ["trip"], "no fields on copies from other apps or on unknown kinds");
  assert.deepEqual(d.trip.map((x) => x.key), ["seat", "buddy", "budget"]);
  assert.deepEqual(d.trip[0].options, ["Aisle", "Window"]);
  assert.equal(d.trip[2].cur, "USD", "a currency that isn't three capitals falls back");
  assert.equal(cleanFieldDefs({ task: Array.from({ length: 20 }, (_, i) => ({ key: `f${i}`, label: `F${i}`, type: "text" })) }).task.length, 12);
  assert.equal(keyFromLabel("Seat preference", ["seatpreference"]), "seatpreference2");
  assert.equal(keyFromLabel("123 Go!"), "go");
});

test("values on records: shape-checked on every save, never run, secrets refused where the kind refuses them", () => {
  const r = cleanRecord("task", { title: "Pack", x: { seat: "Aisle", n: 3, yes: true, tags: ["a", "a", "b"], buddy: { k: "person", id: "p1" }, BAD: 1, obj: { a: 1 }, huge: "y".repeat(5000), nan: NaN, fn: "() => alert(1)" } });
  assert.deepEqual(Object.keys(r.x).sort(), ["buddy", "fn", "huge", "n", "seat", "tags", "yes"]);
  assert.equal(r.x.huge.length, 2000);
  assert.deepEqual(r.x.tags, ["a", "b"]);
  assert.equal(typeof r.x.fn, "string", "just text; nothing is ever executed");
  assert.equal(cleanCustom("nope"), undefined);
  assert.equal(cleanRecord("bridged", { category: "business.deadlines", recordId: "d1", x: { a: "b" } })?.x, undefined, "no fields on copies from other apps");
  assert.ok(cleanRecord("digital", { name: "Email", kind: "account", x: { note: "fine" } })?.x?.note, "ordinary values are fine");
  assert.equal(cleanRecord("digital", { name: "Email", kind: "account", x: { pw: "password: hunter2hunter2" } }), null, "a kind that refuses secrets refuses one in your fields too");
});

test("typed entry: each type checks what it accepts", () => {
  const ok = (def, v) => valueFor(def, v).value, bad = (def, v) => valueFor(def, v).error;
  assert.equal(ok({ type: "number", label: "N" }, "1,250.5"), 1250.5);
  assert.ok(bad({ type: "number", label: "N" }, "lots"));
  assert.equal(ok({ type: "currency", label: "A" }, "19.999"), 20);
  assert.equal(ok({ type: "date", label: "D" }, "2027-02-28"), "2027-02-28");
  assert.ok(bad({ type: "date", label: "D" }, "2027-02-30"));
  assert.equal(ok({ type: "datetime", label: "D" }, "2027-02-28T09:30"), "2027-02-28T09:30");
  assert.equal(ok({ type: "rating", label: "R" }, "4"), 4);
  assert.ok(bad({ type: "rating", label: "R" }, "6"));
  assert.equal(ok({ type: "url", label: "U" }, "https://example.com/a"), "https://example.com/a");
  assert.ok(bad({ type: "url", label: "U" }, "javascript:alert(1)"), "only http and https");
  assert.ok(bad({ type: "url", label: "U" }, "https://user:pw@example.com"), "no credentials in a link");
  assert.equal(ok({ type: "duration", label: "T" }, "1h 30m"), 90);
  assert.equal(ok({ type: "duration", label: "T" }, "45"), 45);
  assert.equal(ok({ type: "select", label: "S", options: ["Aisle", "Window"] }, "Window"), "Window");
  assert.ok(bad({ type: "select", label: "S", options: ["Aisle"] }, "Middle"));
  assert.deepEqual(ok({ type: "multi", label: "M", options: ["a", "b"] }, ["a", "z"]), ["a"]);
  assert.equal(ok({ type: "boolean", label: "B" }, "false"), false);
  assert.deepEqual(ok({ type: "ref", label: "P", ref: "person" }, "person:p1"), { k: "person", id: "p1" });
  assert.ok(bad({ type: "ref", label: "P", ref: "person" }, "trip:t1"), "a link to the kind it names only");
  const defs = [{ key: "seat", type: "select", label: "Seat", options: ["Aisle"] }, { key: "n", type: "number", label: "N" }];
  const r = readValues(defs, { seat: "", n: "x" }, { seat: "Aisle", other: "kept" });
  assert.deepEqual(r.x, { other: "kept" }, "cleared values go; values of other fields stay");
  assert.equal(r.errors.length, 1);
  assert.equal(displayValue({ type: "rating" }, 3), "★★★☆☆");
  assert.equal(displayValue({ type: "duration" }, 95), "1 h 35 min");
  assert.equal(displayValue({ type: "ref" }, { k: "person", id: "gone" }), "A record that's gone");
});

test("links, usage and clearing: a field that points at a record is a link, and is dropped when that record goes", () => {
  const rec = { id: "t1", title: "Trip", x: { buddy: { k: "person", id: "p1" }, seat: "Aisle" } };
  assert.ok(linksOf("trip", rec).some((l) => l.k === "person" && l.id === "p1" && l.rel === "buddy"));
  assert.deepEqual(unlinkPatch("trip", rec, { k: "person", id: "p1" }), { x: { seat: "Aisle" } });
  const recs = [rec, { id: "t2", x: { seat: "Window" } }, { id: "t3" }];
  assert.deepEqual(fieldUsage([{ key: "seat" }, { key: "buddy" }], recs), { seat: 2, buddy: 1 });
  assert.deepEqual(clearPlan("seat", recs), [{ id: "t1", x: { buddy: { k: "person", id: "p1" } } }, { id: "t2", x: undefined }]);
  assert.equal(customHay({ x: { a: "Aisle seat", n: 3, l: ["vegetarian"] } }), "Aisle seat vegetarian");
});

let dir, server, base, store;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), "ash-s11fields-"));
  store = await openStore({ file: join(dir, "data.json") });
  server = await createApp({ store, root, password: "", secret: "f".repeat(32), requireAuth: false, backupSchedule: false, notifySchedule: false, feedSchedule: false, connSchedule: false, jobSchedule: false });
  await new Promise((r) => server.listen(0, r));
  base = `http://localhost:${server.address().port}`;
});
after(async () => { await server.shutdown(); await rm(dir, { recursive: true, force: true }); });

test("server: values are kept through the items route, searched, and survive without their definition", async () => {
  const put = await fetch(`${base}/api/items/trip/tr1`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Lisbon", x: { seat: "Aisle please", bad: { nope: 1 } } }) });
  assert.equal(put.status, 200, await put.text());
  const saved = (await store.listItems("trip")).find((t) => t.id === "tr1");
  assert.deepEqual(saved.x, { seat: "Aisle please" });
  const s = await (await fetch(`${base}/api/search?q=aisle&scope=records`)).json();
  assert.ok(s.records.rows.some((r) => r.id === "tr1"), "found by its field's value");
  // no definition exists in settings at all: the value is still kept (a restore never drops it)
  assert.deepEqual((await store.getMeta("hq"))?.fields || {}, {});
});
