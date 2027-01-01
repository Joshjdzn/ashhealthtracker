// Record fields: a kind's own fields never collide with the ones cleanRecord gives every record
// (id, timestamps, archived, the provenance `source`, links, prov, hist), which would overwrite them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { KINDS, KIND_IDS, SHARED_FIELDS, cleanRecord } from "../js/hq/records.js";

test("no record kind reuses a field every record already has", () => {
  assert.ok(SHARED_FIELDS.includes("source") && SHARED_FIELDS.includes("prov"), "the shared list covers provenance");
  const clashes = KIND_IDS.flatMap((k) => Object.keys(KINDS[k].fields).filter((f) => SHARED_FIELDS.includes(f)).map((f) => `${k}.${f}`));
  assert.deepEqual(clashes, []);
});

test("a business metric keeps where the figure came from, in your words; its provenance stays provenance", () => {
  const r = cleanRecord("bizmetric", { period: "2026-12-01", metric: "revenue", value: 52500, from: "Specular HQ monthly report" });
  assert.equal(r.from, "Specular HQ monthly report");
  assert.equal(r.source, "manual");
  const imported = cleanRecord("bizmetric", { period: "2026-12-01", metric: "revenue", value: 1, from: "Stripe export", source: "import" });
  assert.deepEqual([imported.from, imported.source], ["Stripe export", "import"], "typing a source no longer resets an imported record to manual");
  // a record saved before the rename only ever kept "manual" there (the text was overwritten on save): nothing to recover, nothing invented
  const old = cleanRecord("bizmetric", { period: "2026-11-01", metric: "profit", value: 2, source: "manual" });
  assert.equal(old.source, "manual");
  assert.equal(old.from, undefined);
});

test("a holding's source is the shared provenance: stored holdings come back exactly as they were", () => {
  const base = { accountId: "a1", symbol: "VTI", value: 1000, asOf: "2026-12-20" };
  for (const source of ["import", "connected", "manual"]) assert.equal(cleanRecord("holding", { ...base, source }).source, source, source);
  assert.equal(cleanRecord("holding", base).source, "manual", "no source given is manual, as before");
  const stored = cleanRecord("holding", { ...base, source: "import", importId: "imp1" }, new Date("2026-12-20T10:00:00Z"));
  const again = cleanRecord("holding", stored, new Date("2026-12-20T10:00:00Z"));
  assert.deepEqual(again, stored);
});
