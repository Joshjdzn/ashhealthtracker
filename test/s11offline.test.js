// Sprint 11 §28: unsent changes kept on this device. One entry per record (latest wins), capped, 7-day expiry,
// private groups only when allowed on this device, switched off entirely by the device setting, and clearable.
import { test } from "node:test";
import assert from "node:assert/strict";
import { keepUnsent, dropUnsent, unsent, pruneUnsent, clearUnsent, mayKeep, OUTBOX_KEY, OUTBOX_MAX } from "../js/hq/outbox.js";
import { groupOf } from "../js/hq/records.js";

const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m }; };

test("one entry per record, the latest edit wins; dropped once sent", () => {
  const s = mem();
  keepUnsent(s, { kind: "task", rec: { id: "t1", title: "v1" }, base: "2027-01-01T00:00:00.000Z" });
  keepUnsent(s, { kind: "task", rec: { id: "t1", title: "v2" }, base: "2027-01-01T00:00:00.000Z" });
  keepUnsent(s, { kind: "note", rec: { id: "n1", title: "idea" } });
  assert.deepEqual(unsent(s).map((e) => [e.kind, e.rec.title]), [["task", "v2"], ["note", "idea"]]);
  assert.equal(unsent(s)[0].base, "2027-01-01T00:00:00.000Z", "the server version it was based on is kept, so it can't overwrite a newer one");
  dropUnsent(s, "task", "t1");
  assert.deepEqual(unsent(s).map((e) => e.rec.id), ["n1"]);
  clearUnsent(s);
  assert.equal(s.getItem(OUTBOX_KEY), null, "nothing left behind");
});

test("expiry, cap, junk and blocked storage", () => {
  const s = mem(), now = Date.parse("2027-01-10T12:00:00Z");
  keepUnsent(s, { kind: "task", rec: { id: "old" }, at: "2027-01-01T12:00:00Z" });
  keepUnsent(s, { kind: "task", rec: { id: "new" }, at: "2027-01-09T12:00:00Z" });
  const r = pruneUnsent(s, now);
  // Sprint 12 (independent review): an expired entry is handed back to be reported, not just counted and deleted
  assert.deepEqual(r.expired.map((e) => e.rec.id), ["old"]);
  assert.deepEqual(r.kept.map((e) => e.rec.id), ["new"]);
  // Sprint 12: at the limit a new edit is refused (and reported by the page); nothing already stored is pushed out
  const results = [];
  for (let i = 0; i < OUTBOX_MAX + 20; i++) results.push(keepUnsent(s, { kind: "task", rec: { id: `t${i}` } }));
  assert.equal(unsent(s).length, OUTBOX_MAX);
  assert.ok(unsent(s).some((e) => e.rec.id === "new"), "the oldest entry is still there");
  assert.equal(results.filter((x) => x.ok === false && x.reason === "full").length, 21, "the ones that didn't fit say so");
  s.setItem(OUTBOX_KEY, "{not json"); assert.deepEqual(unsent(s), []);
  s.setItem(OUTBOX_KEY, JSON.stringify([{ kind: "task" }, null, { kind: 3, rec: { id: "x" } }])); assert.deepEqual(unsent(s), []);
  const blocked = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); }, removeItem: () => {} };
  assert.deepEqual(unsent(blocked), []);
  assert.deepEqual(keepUnsent(blocked, { kind: "task", rec: { id: "a" } }), { ok: false, reason: "storage" });
});

test("what may be kept: ordinary records yes; private groups only when allowed here; nothing when switched off", () => {
  assert.equal(mayKeep(groupOf("task", { title: "x" }), {}), true);
  assert.equal(mayKeep(groupOf("journal", {}), {}), false);
  assert.equal(mayKeep(groupOf("journal", {}), { journal: true }), true);
  assert.equal(mayKeep(groupOf("task", { private: true }), {}), false, "a task marked private is in the private group");
  assert.equal(mayKeep(groupOf("txn", {}), { finance: true }), true);
  assert.equal(mayKeep(null, {}, false), false, "the device setting switches it off entirely");
});
