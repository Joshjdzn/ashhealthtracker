// Sprint 11 §25, Capture 3.0 (js/hq/capq.js): a durable queue that keeps captures until the server has them (failed ones
// are kept and shown, never silently dropped; old ones expire), and the capture inbox's states.
import { test } from "node:test";
import assert from "node:assert/strict";
import { enqueue, dequeue, markFailed, pending, prune, captureStates } from "../js/hq/capq.js";

test("capture queue: kept until saved, failures kept and shown, expiry after 14 days", () => {
  const now = Date.parse("2027-01-10T12:00:00Z");
  let q = enqueue([], { id: "a", text: "buy oat milk", suggested: "shopping" }, now);
  q = enqueue(q, { id: "b", text: "call mom" }, now);
  q = enqueue(q, { id: "a", text: "buy oat milk and eggs", suggested: "shopping" }, now);
  assert.deepEqual(q.map((x) => [x.id, x.text]), [["b", "call mom"], ["a", "buy oat milk and eggs"]], "the same capture is replaced, not doubled");
  assert.deepEqual(pending(q, new Set(["b"]), now).map((x) => x.id), ["a"], "one the server already has isn't sent again");
  q = markFailed(q, "a");
  assert.deepEqual(pending(q, new Set(), now).map((x) => x.id), ["b"]); assert.equal(q.find((x) => x.id === "a").failed, true);
  assert.deepEqual(dequeue(q, "b").map((x) => x.id), ["a"]);
  const old = enqueue([], { id: "o", text: "x" }, now - 15 * 86400000);
  assert.deepEqual(pending(old, new Set(), now), []); assert.deepEqual(prune(old, new Set(), now), []);
  assert.equal(enqueue([], { id: "l", text: "y".repeat(5000) }, now)[0].text.length, 2000);
});

test("capture inbox: unprocessed, needs a look, duplicates, waiting, failed, filed, dismissed", () => {
  const caps = [{ id: "1", text: "Dinner Friday", status: "inbox" }, { id: "2", text: "dinner friday!", status: "inbox" }, { id: "3", text: "Renew passport", status: "inbox" }, { id: "4", text: "meet sometime", status: "inbox" }, { id: "5", text: "x", status: "filed" }, { id: "6", text: "y", status: "dismissed" }, { id: "7", text: "Idea", status: "inbox" }];
  const s = captureStates(caps, { queue: [{ id: "q1", text: "offline one" }, { id: "q2", text: "refused", failed: true }, { id: "7", text: "Idea" }], tasks: [{ title: "Renew passport", status: "open" }], ambiguous: (c) => c.text === "meet sometime" });
  assert.deepEqual(Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v.map((x) => x.id)])), { unprocessed: ["7"], correction: ["4"], duplicates: ["1", "2", "3"], waiting: ["q1"], failed: ["q2"], completed: ["5"], archived: ["6"] });
});
