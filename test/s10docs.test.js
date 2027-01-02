// Sprint 10 documents: a local category suggestion (never applied for you), renewal history, search that never reads
// file contents, folders, and what's coming up (js/hq/docs2.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { suggestCategory, renewalChain, searchDocs, collections, expiring } from "../js/hq/docs2.js";
import { cleanRecord } from "../js/hq/records.js";

test("a category suggestion comes from the words you typed, or nothing", () => {
  assert.equal(suggestCategory("Car insurance card"), "insurance");
  assert.equal(suggestCategory("Passport"), "identity");
  assert.equal(suggestCategory("Lease agreement"), "contract");
  assert.equal(suggestCategory("W-2 2026"), "tax");
  assert.equal(suggestCategory("Something"), null);
});

test("renewal history, search, folders and expiry", () => {
  const docs = [
    { id: "p1", title: "Passport", expires: "2022-03-01", collection: "Travel docs" },
    { id: "p2", title: "Passport", expires: "2032-03-01", renewedFrom: "p1", collection: "Travel docs", holder: "Me" },
    { id: "i1", title: "Car insurance", expires: "2027-01-20", remindDays: 30, notes: "policy ending 1234" },
    { id: "w1", title: "Dishwasher warranty", expires: "2026-12-01" },
    { id: "loop1", title: "A", renewedFrom: "loop2" }, { id: "loop2", title: "B", renewedFrom: "loop1" },
  ];
  assert.deepEqual(renewalChain(docs, "p1").map((d) => d.id), ["p2", "p1"], "from either end, newest first");
  assert.equal(renewalChain(docs, "loop1").length, 2, "a loop stops");
  assert.deepEqual(searchDocs(docs, "policy").map((d) => d.id), ["i1"], "notes are searched; file contents never are");
  assert.deepEqual(collections(docs), [{ name: "Travel docs", n: 2 }]);
  assert.deepEqual(expiring(docs, "2027-01-01", 90).map((x) => [x.d.id, x.days]), [["w1", -31], ["i1", 19]], "a renewed passport isn't 'expired'");
  const r = cleanRecord("doc", { title: "Lease", category: "contract", collection: "Home", holder: "Me", issued: "2026-01-01", renewedFrom: "x", related: ["y"] });
  assert.equal(r.category, "contract"); assert.equal(r.collection, "Home"); assert.equal(r.renewedFrom, "x");
});
