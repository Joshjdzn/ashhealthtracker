/* ──────────────────────────────────────────────────────────────────────────
   Sprint 11 §29: keys for a companion app, Shortcuts and widgets.

   A narrow, scoped API for things that aren't a browser: an iPhone Shortcut,
   a home-screen widget, or the native companion app if it's ever built
   (docs/NATIVE_COMPANION.md). Each device gets its own key, made on the
   Devices page after a recent sign-in, shown once, revocable at any time.
   Only a keyed fingerprint is stored (like sessions), never the key.

   Scopes (each key has only the ones you tick):
     glance   GET  /api/companion/v1/glance   counts for today, safe for a lock
                                              screen: tasks due and overdue, the
                                              time of the next event, captures
                                              waiting. Never titles, names,
                                              places, amounts or health.
     capture  POST /api/companion/v1/capture  one line of text into Captures
                                              (like the capture box). Nothing
                                              else can be written.
   No key can read records, change settings or reach anything else; 60
   requests a minute per key (counted in the database, so across workers).
   Nothing here needs an Apple Developer account.
   ────────────────────────────────────────────────────────────────────────── */
import { randomBytes } from "node:crypto";
import { cleanRecord, cleanHQ } from "../js/hq/records.js";
import { taskBuckets, eventsBetween } from "../js/hq/time.js";
import { ownerDay, localNow } from "./notify.mjs";
import { credList, useCredential } from "./credstore.mjs";

export const COMPANION_SCOPES = { glance: "Today at a glance (counts only)", capture: "Send a capture" };
const MAX_DEVICES = 20, RATE_PER_MIN = 60;
const KEY_RE = /^Bearer (acd1_([a-f0-9]{12})_([A-Za-z0-9_-]{20,64}))$/;

export function createCompanion({ store, vault, now = () => Date.now(), secLog = async () => {} }) {
  const dom = vault.domain("companion");
  // Sprint 12: every change to the list is one atomic read-modify-write (credstore.mjs), so a revocation can't be
  // undone by a request that read the list earlier, and two keys made at once are both kept
  const creds = credList(store, "companion.devices", { keep: 50 });
  const view = (d) => ({ id: d.id, name: d.name, scopes: d.scopes, createdAt: d.createdAt, lastUsedAt: d.lastUsedAt || null, revokedAt: d.revokedAt || null });

  async function create(name, scopes) {
    const sc = [...new Set((Array.isArray(scopes) ? scopes : []).filter((s) => COMPANION_SCOPES[s]))];
    if (!sc.length) throw Object.assign(new Error("Choose what this device may do"), { status: 400 });
    const label = String(name || "").replace(/\s+/g, " ").trim().slice(0, 60) || "Companion";
    const id = randomBytes(6).toString("hex"), secret = randomBytes(24).toString("base64url");
    await creds.update((list) => {
      if (list.filter((d) => !d.revokedAt).length >= MAX_DEVICES) throw Object.assign(new Error("That's plenty of devices: revoke one first"), { status: 400 });
      list.push({ id, name: label, scopes: sc, hash: dom.mac(`${id}.${secret}`), createdAt: new Date(now()).toISOString(), lastUsedAt: null, revokedAt: null });
      return list;
    });
    return { id, key: `acd1_${id}_${secret}`, scopes: sc, name: label };
  }
  /** → true if a live key was revoked now (false when it didn't exist or was already revoked) */
  const revoke = async (id) => (await creds.revokeWhere((d) => d.id === id, now())) > 0;
  /** Sprint 12: revoke every live key at once (sign out everywhere, a lost phone). → how many */
  const revokeAll = async () => creds.revokeWhere(() => true, now());
  const list = async () => (await creds.all()).map(view).reverse();

  /** Which device a bearer key belongs to, if it may use scope. → { device } | { status, error } */
  async function auth(req, scope) {
    const m = String(req.headers.authorization || "").match(KEY_RE);
    if (!m) return { status: 401, error: "A companion key is needed (Authorization: Bearer acd1_…)" };
    const d = (await creds.all()).find((x) => x.id === m[2]);
    if (!d || !dom.macMatches(`${m[2]}.${m[3]}`, d.hash)) return { status: 401, error: "That key isn't recognised" };
    // the decision is made again under the lock, against the list as it is stored now
    const r = await useCredential(store, creds.key, { id: d.id, hash: d.hash, at: now(), limit: RATE_PER_MIN, touchEveryMs: 60_000,
      check: (c) => (c.revokedAt ? { status: 401, error: "That key was revoked" } : !c.scopes?.includes(scope) ? { status: 403, error: "This key can't do that" } : null) });
    return r.entry ? { device: r.entry } : r;
  }

  /** Counts only: nothing here names or describes anything, so it's safe on a lock screen or a widget. */
  async function glance() {
    const day = await ownerDay(store, now()), today = day.key;
    const live = (l) => (l || []).filter((x) => x && !x.archived);
    const [tasks, events, captures] = await Promise.all([store.listItems("task"), store.listItems("event"), store.listItems("capture")]);
    const b = taskBuckets(live(tasks), today);
    // the rest of today: after midnight but before your day starts, today's events are all behind you
    const tz = (await store.getMeta("notifySettings"))?.timeZone || "America/New_York";
    const cal = localNow(tz, now());
    const upcoming = cal.key !== today ? [] : eventsBetween(live(events), today, today).filter((o) => !o.allDay && o.start != null && o.start >= cal.minutes).sort((a, c) => a.start - c.start);
    const hm = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
    return { day: today, tasksDue: b.today.length, overdue: b.overdue.length, nextEventAt: upcoming[0] ? hm(upcoming[0].start) : null, eventsLeft: upcoming.length, capturesWaiting: live(captures).filter((c) => (c.status || "inbox") === "inbox").length,
      note: "Counts only. Open Ash HQ for the details." };
  }
  async function capture(text, deviceName) {
    const rec = cleanRecord("capture", { text: String(text ?? "").slice(0, 2000), status: "inbox", source: "external", prov: { via: "external", label: deviceName.slice(0, 120), at: new Date(now()).toISOString() } });
    if (!rec) throw Object.assign(new Error("Send some text"), { status: 400 });
    await store.putItem("capture", rec.id, rec);
    return { ok: true, id: rec.id };
  }

  /** /api/companion/v1/* (no session: the bearer key is the credential). → true if handled */
  async function route(req, res, path, json, readJson) {
    if (!path.startsWith("/api/companion/v1/")) return false;
    res.setHeader("cache-control", "no-store");
    const method = req.method;
    if (path === "/api/companion/v1/glance") {
      if (method !== "GET") { json(res, 405, { error: "GET only" }); return true; }
      const a = await auth(req, "glance");
      if (a.error) { if (a.retryAfter) res.setHeader("retry-after", String(a.retryAfter)); json(res, a.status, { error: a.error }); return true; }
      json(res, 200, await glance()); return true;
    }
    if (path === "/api/companion/v1/capture") {
      if (method !== "POST") { json(res, 405, { error: "POST only" }); return true; }
      const a = await auth(req, "capture");
      if (a.error) { if (a.retryAfter) res.setHeader("retry-after", String(a.retryAfter)); json(res, a.status, { error: a.error }); return true; }
      try { const body = await readJson(req); json(res, 200, await capture(body?.text, a.device.name)); } catch (e) { json(res, e.status || 400, { error: e.message || "Couldn't save that" }); }
      return true;
    }
    json(res, 404, { error: "Not found" });
    return true;
  }
  return { create, revoke, revokeAll, list, auth, glance, capture, route };
}
