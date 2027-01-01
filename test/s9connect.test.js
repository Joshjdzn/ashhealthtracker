// Sprint 09: the Connections Centre. Every required provider is listed with how it connects, what it gives, what it may
// do, how often it syncs and the file import you can use instead. Statuses come only from real facts; nothing is
// shown as working until data has arrived, and providers with no authorised route say so.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CATALOG, integrationStatus, evidence } from "../js/hq/integrations.js";

const by = (id) => CATALOG.find((e) => e.id === id);
const T = "2027-01-15";

test("the catalog covers every account the brief names, each fully described", () => {
  for (const id of ["gmail", "gcal", "apple", "chase", "fidelity", "vanguard", "robinhood", "coinbase", "venmo", "simplefin", "anthropic"]) {
    const e = by(id);
    assert.ok(e, `${id} is listed`);
    for (const k of ["name", "route", "perms", "every", "imports", "manage"]) assert.ok(e[k], `${id}.${k}`);
    assert.ok(e.can?.length, `${id} says what it gives`);
    assert.equal(e.implemented, true);
  }
  for (const id of ["chase", "fidelity", "vanguard", "robinhood", "coinbase", "venmo", "simplefin"]) assert.match(by(id).perms, /read-only|Read-only/i, `${id} is read-only`);
  for (const id of ["robinhood", "venmo", "coinbase"]) assert.ok(by(id).blocked, `${id} says what the provider doesn't allow`);
  assert.ok(CATALOG.every((e) => !/password/i.test(`${e.needs || ""} ${e.route}`)), "no entry asks for a password");
  assert.match(evidence(by("chase")).live, /not verified by the developer/);
});

test("nothing set up: nothing claims to work", () => {
  for (const e of CATALOG) {
    const s = integrationStatus(e, { today: T });
    assert.notEqual(s.state, "live", `${e.id} isn't live without facts`);
    assert.equal(s.last, null);
  }
  assert.equal(integrationStatus(by("gmail"), { today: T, google: { configured: true } }).state, "ready");
});

test("Google: a synced account is live; one asking to sign in again needs you; synthetic accounts don't count", () => {
  const ok = { provider: "google", account: "me@example.com", status: "ok", services: { mail: { allowed: true, status: "ok", lastOk: "2027-01-15T09:00:00Z" }, calendar: { allowed: false } } };
  let s = integrationStatus(by("gmail"), { today: T, conns: [ok] });
  assert.equal(s.state, "live");
  assert.equal(s.last, "2027-01-15T09:00:00Z");
  assert.equal(integrationStatus(by("gcal"), { today: T, conns: [ok] }).state, "off", "calendar wasn't allowed");
  s = integrationStatus(by("gmail"), { today: T, conns: [{ ...ok, status: "auth", statusText: "Google asked you to sign in again" }] });
  assert.equal(s.state, "attention");
  assert.match(s.manual, /Reconnect/);
  s = integrationStatus(by("gmail"), { today: T, conns: [{ ...ok, services: { mail: { allowed: true, status: "error", lastError: "403 from Google", lastOk: "2027-01-10T00:00:00Z", lastTry: "2027-01-15T00:00:00Z" } } }] });
  assert.equal(s.error, "403 from Google");
  assert.equal(integrationStatus(by("gmail"), { today: T, conns: [{ ...ok, synthetic: true }] }).state, "off");
});

test("Apple Health: live while data arrives, needs you after three quiet days", () => {
  assert.equal(integrationStatus(by("apple"), { today: T, apple: { at: "2027-01-15T07:00:00Z", source: "Health Auto Export", days: 2 } }).state, "live");
  const s = integrationStatus(by("apple"), { today: T, apple: { at: "2027-01-10T07:00:00Z" } });
  assert.equal(s.state, "attention");
  assert.match(s.label, /Quiet for 5 days/);
});

test("banks and brokers: SimpleFIN data is live; files show how current they are; nothing is invented", () => {
  const accounts = [{ id: "a1", name: "Chase Sapphire", institution: "Chase" }, { id: "a2", name: "Brokerage", institution: "Fidelity" }];
  const txns = [{ id: "t1", accountId: "a1", date: "2027-01-12", importId: "sf:c1" }];
  const holdings = [{ id: "h1", accountId: "a2", asOf: "2026-12-31" }];
  assert.equal(integrationStatus(by("chase"), { today: T, accounts, txns }).state, "live");
  const f = integrationStatus(by("fidelity"), { today: T, accounts, holdings });
  assert.equal(f.state, "files");
  assert.match(f.label, /up to 2026-12-31/);
  assert.equal(integrationStatus(by("vanguard"), { today: T, accounts }).state, "off");
  const v = integrationStatus(by("venmo"), { today: T, peers: [{ id: "p", platform: "venmo", date: "2027-01-03" }] });
  assert.equal(v.state, "files");
  assert.deepEqual(v.coverage, ["1 payment with people"], "one of a thing is singular");
  const sf = integrationStatus(by("simplefin"), { today: T, conns: [{ provider: "simplefin", name: "Bridge", status: "ok", services: { finance: { allowed: true, status: "ok", lastOk: "2027-01-15T05:00:00Z", found: [1, 2, 3] } } }] });
  assert.equal(sf.state, "live");
  assert.match(sf.coverage[0], /3 accounts/);
});

test("Anthropic: a key alone isn't 'on'; the page never sees the key", () => {
  assert.equal(integrationStatus(by("anthropic"), { today: T, ai: { key: true, on: false } }).state, "ready");
  assert.equal(integrationStatus(by("anthropic"), { today: T, ai: { key: true, on: true } }).state, "live");
  assert.equal(integrationStatus(by("anthropic"), { today: T, ai: { key: false, on: true } }).state, "off");
});
