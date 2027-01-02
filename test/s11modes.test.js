// Sprint 11 A, life modes (js/hq/modes.js): a mode reorders departments and quick actions without hiding anything,
// lets only some notification priorities through now (the rest wait for the digest, nothing dropped), ends on its
// date, is suggested from records with a reason and never switched on by itself; the settings are checked.
import { test } from "node:test";
import assert from "node:assert/strict";
import { MODES, activeMode, notifyNow, orderFor, quickFor, suggestModes } from "../js/hq/modes.js";
import { cleanHQ } from "../js/hq/records.js";

test("modes: the active mode, its end date and your changes", () => {
  assert.equal(activeMode(cleanHQ({}), "2027-01-01"), null);
  const hq = cleanHQ({ modes: { active: "travel", until: "2027-01-03", custom: { travel: { notify: "critical" } } } });
  assert.equal(activeMode(hq, "2027-01-02").notify, "critical");
  assert.equal(activeMode(hq, "2027-01-03").id, "travel");
  assert.equal(activeMode(hq, "2027-01-04"), null, "a mode ends on its date");
  assert.equal(cleanHQ({ modes: { active: "party" } }).modes.active, null);
  assert.deepEqual(cleanHQ({ modes: { custom: { gym: { focus: ["health", "nope"] } } } }).modes.custom.gym.focus, ["health"]);
});

test("modes: notifications wait for the digest rather than being dropped; critical always comes through", () => {
  assert.equal(notifyNow(null, "info"), true);
  assert.equal(notifyNow({ notify: "important" }, "info"), false);
  assert.equal(notifyNow({ notify: "important" }, "important"), true);
  assert.equal(notifyNow({ notify: "important" }, "reminder"), true);
  assert.equal(notifyNow({ notify: "critical" }, "important"), false);
  assert.equal(notifyNow({ notify: "critical" }, "critical"), true);
  assert.equal(notifyNow({ notify: "all" }, "info"), true);
});

test("modes: order and quick actions put the mode first and keep everything else", () => {
  const order = ["health", "time", "goals", "wealth", "travel", "mind"];
  const o = orderFor({ focus: ["travel", "wealth"] }, order);
  assert.deepEqual(o, ["travel", "wealth", "health", "time", "goals", "mind"]);
  assert.equal(o.length, order.length, "nothing hidden");
  assert.deepEqual(orderFor(null, order), order);
  assert.deepEqual(quickFor({ quick: ["expense", "task"] }, ["task", "event"]), ["expense", "task", "event"]);
  for (const m of Object.values(MODES)) assert.ok(["all", "important", "critical"].includes(m.notify));
});

test("modes: suggestions come from your records with a reason, skip what's on or set aside, never switch", () => {
  const hq = cleanHQ({});
  const base = { today: "2027-01-13", weekday: 3, minutes: 10 * 60 };
  const trip = { name: "Athens & Naxos", start: "2027-01-12", end: "2027-01-17", purpose: "leisure" };
  let s = suggestModes(hq, { ...base, trips: [trip] });
  assert.deepEqual(s.map((x) => x.id), ["vacation"], "a leisure trip suggests vacation, and not work");
  assert.match(s[0].why, /Athens/);
  s = suggestModes(hq, { ...base, trips: [{ ...trip, purpose: "business" }] });
  assert.equal(s[0].id, "travel");
  s = suggestModes(hq, { ...base, events: [{ title: "Gym: legs", start: "2027-01-13", startTime: "10:00", endTime: "11:00" }] });
  assert.deepEqual(s.map((x) => x.id), ["gym", "work"]);
  s = suggestModes(hq, { ...base, minutes: 21 * 60 });
  assert.deepEqual(s.map((x) => x.id), ["evening"]);
  s = suggestModes(hq, { today: "2027-01-17", weekday: 0, minutes: 17 * 60 });
  assert.deepEqual(s.map((x) => x.id), ["review"]);
  const on = cleanHQ({ modes: { active: "work" } });
  assert.deepEqual(suggestModes(on, base), [], "the active mode isn't suggested again");
  const later = cleanHQ({ modes: { dismissed: { work: "2027-01-13" } } });
  assert.deepEqual(suggestModes(later, base), [], "set aside for the day");
  assert.equal(hq.modes.active, null, "suggesting never switches anything on");
});

test("modes: the notifier holds what a mode doesn't let through for the digest, and keeps it in the list", async () => {
  const { mkdtemp, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { openStore } = await import("../server/db.mjs");
  const { createNotifier } = await import("../server/notify.mjs");
  const dir = await mkdtemp(join(tmpdir(), "ash-modes-"));
  const store = await openStore({ file: join(dir, "s.json") });
  try {
    const t = Date.parse("2027-01-13T15:00:00Z");
    const nt = createNotifier({ store, now: () => t });
    await nt.saveSettings({ timeZone: "UTC", quiet: { on: false } });
    await store.setMeta("hq", { modes: { active: "vacation" } });
    const info = await nt.emit({ type: "x", category: "hq", priority: "important", key: "a", title: "A bill is due" });
    assert.equal(info.held, "daily", "Vacation lets only urgent things through now");
    assert.equal(info.heldMode, "Vacation");
    const urgent = await nt.emit({ type: "x", category: "hq", priority: "critical", key: "b", title: "Sign-in from a new device" });
    assert.equal(urgent.held, null);
    const l = await nt.list();
    assert.deepEqual([l.items.length, l.held], [1, 1], "nothing is dropped: the held one waits for the digest");
    await store.setMeta("hq", { modes: { active: null } });
    const later = await nt.emit({ type: "x", category: "hq", priority: "important", key: "c", title: "Another" });
    assert.equal(later.held, null, "with no mode, as usual");
  } finally { await store.close?.(); await rm(dir, { recursive: true, force: true }); }
});
