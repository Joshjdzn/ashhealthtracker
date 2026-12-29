/* The Google Calendar connector: syncing calendars into Ash HQ, and the
   changes you make (each one previewed on the page first).

   Sync, per calendar you keep switched on:
   - First time (or when Google says the sync token expired, 410): every
     event from 90 days ago on, page by page; events no longer there are
     removed. Google's nextSyncToken is kept per calendar.
   - After that: only what changed since the token (showDeleted), so a
     moved, edited or cancelled event is updated here.
   Events become ordinary Ash HQ event records with a `gcal` reference
   ("connection|calendar|event"), so every calendar view shows them. A
   cancelled occurrence of a repeating event becomes a skipped date; a
   changed one becomes its own event linked to the series (`of`).

   Writes need the "Change your calendar events" permission. Updates carry
   the event's etag (If-Match): if it changed in Google meanwhile, nothing is
   overwritten and the page is told (409). Invitations go out only when you
   chose "send invitations" in the preview. */

import { randomBytes, createHash } from "node:crypto";
import { cleanRecord } from "../js/hq/records.js";
import { fromGoogle, toGoogle, gEventId, gcalRef, zoneParts, googleUids, icsUid } from "../js/hq/gcalmap.js";
import { ApiError } from "./google.mjs";

const WINDOW_DAYS = 90;

export function createGcal({ store, tz = async () => null }) {
  const enc = encodeURIComponent;
  async function putEvent(id, fields) {
    const prev = await store.getItem("event", id);
    // what only Ash HQ knows about the event (your category) survives Google's changes
    const rec = cleanRecord("event", { category: prev?.category, ...fields, id, createdAt: prev?.createdAt });
    if (!rec) return null;
    // unchanged? (guests get fresh list ids each time they're cleaned, so those don't count)
    const same = (r) => JSON.stringify({ ...r, updatedAt: 0, attendees: (r.attendees || []).map(({ id: _, ...a }) => a) });
    if (prev && same(prev) === same(rec)) { unchanged.add(prev); return prev; }
    await store.putItem("event", id, rec);
    return rec;
  }
  const unchanged = new WeakSet(); // what putEvent returned without writing: a sync doesn't count it as a change
  const wrote = (r) => !!r && !unchanged.has(r);
  const origDate = (ev, zone) => (ev.originalStartTime?.dateTime ? zoneParts(ev.originalStartTime.dateTime, zone).date : ev.originalStartTime?.date);

  async function sync({ conn, call, cp, save, endpoints, options = {}, now = () => Date.now() }) {
    const base = endpoints.calendar;
    const list = (await call(`${base}/users/me/calendarList`)).items || [];
    // times are placed in your time zone; until the page has told the server yours, the primary calendar's
    // (the server itself runs in UTC, which would put every event at the wrong hour)
    const zone = (await tz()) || list.find((c) => c.primary)?.timeZone || undefined;
    if (cp.zone !== (zone || null)) { cp.tokens = {}; cp.zone = zone || null; } // your zone changed: re-read so every time moves with it
    cp.cals = list.slice(0, 50).map((c) => ({ id: c.id, name: c.summaryOverride || c.summary || c.id, color: c.backgroundColor || null, role: c.accessRole, primary: !!c.primary }));
    cp.tokens ||= {};
    const off = options.cals || {}; // calId → false: not synced
    const priv = options.priv || {}; // calId → true: everything from it is private (off-site copies, search, notifications)
    cp.priv ||= {};
    let fetched = 0, changed = 0;
    const all = await store.listItems("event");
    for (const cal of cp.cals) {
      const mine = (e) => String(e.gcal || "").startsWith(`${conn.id}|${cal.id}|`);
      if (off[cal.id] === false) { // switched off: its copies go
        for (const e of all.filter(mine)) { await store.deleteItem("event", e.id); changed += 1; }
        delete cp.tokens[cal.id];
        continue;
      }
      const isPriv = priv[cal.id] === true;
      // privacy changed: read the calendar again in full so every copy carries the new setting
      if (!!cp.priv[cal.id] !== isPriv) { delete cp.tokens[cal.id]; cp.priv[cal.id] = isPriv; }
      const map = (ev) => { const f = fromGoogle(ev, { connId: conn.id, calId: cal.id, calName: cal.name, tz: zone }); if (isPriv) f.private = true; return f; };
      let token = cp.tokens[cal.id] || null;
      let full = !token, pageToken, guard = 0;
      const seen = new Set();
      const skips = new Map(); // series id → dates to skip
      while (guard++ < 200) {
        let r;
        try {
          r = await call(`${base}/calendars/${enc(cal.id)}/events`, { query: token ? { syncToken: token, pageToken, showDeleted: true, maxResults: 250 } : { timeMin: new Date(now() - WINDOW_DAYS * 86400000).toISOString(), pageToken, maxResults: 250, singleEvents: false } });
        } catch (e) {
          // the token expired: start this calendar again from scratch (a full read, then stale copies go)
          if (e.status === 410 && token) { token = null; full = true; pageToken = undefined; seen.clear(); skips.clear(); delete cp.tokens[cal.id]; continue; }
          throw e;
        }
        for (const ev of r.items || []) {
          fetched += 1;
          const id = gEventId(conn.id, cal.id, ev.id);
          seen.add(id);
          if (ev.recurringEventId) {
            const series = gEventId(conn.id, cal.id, ev.recurringEventId);
            const d = origDate(ev, zone);
            if (d) skips.set(series, [...(skips.get(series) || []), d]);
            if (ev.status === "cancelled") { if (await store.getItem("event", id)) { await store.deleteItem("event", id); changed += 1; } continue; }
            if (wrote(await putEvent(id, { ...map(ev), of: series, ofDate: d }))) changed += 1;
            continue;
          }
          if (ev.status === "cancelled") {
            for (const e of (await store.listItems("event")).filter((x) => x.id === id || x.of === id)) { await store.deleteItem("event", e.id); changed += 1; }
            continue;
          }
          const fields = map(ev);
          const prev = await store.getItem("event", id);
          if (fields.recur && prev?.recur?.skip) fields.recur.skip = [...new Set([...(fields.recur.skip || []), ...prev.recur.skip])].sort();
          if (wrote(await putEvent(id, fields))) changed += 1;
        }
        pageToken = r.nextPageToken;
        if (r.nextSyncToken) cp.tokens[cal.id] = r.nextSyncToken;
        await save(cp);
        if (!pageToken) break;
      }
      // cancelled or changed occurrences: their dates come off the series
      for (const [series, dates] of skips) {
        const s = await store.getItem("event", series);
        if (s?.recur) {
          const skip = [...new Set([...(s.recur.skip || []), ...dates])].sort();
          if (skip.length !== (s.recur.skip || []).length) { await putEvent(series, { ...s, recur: { ...s.recur, skip } }); changed += 1; }
        }
      }
      if (full) for (const e of (await store.listItems("event")).filter(mine)) if (!seen.has(e.id)) { await store.deleteItem("event", e.id); changed += 1; }
      await save(cp);
    }
    // a subscription (ICS) to the same calendar: its copies of these events go; the feed keeps skipping them
    const now_ = await store.listItems("event");
    const uids = googleUids(now_);
    for (const e of now_) if (e.sub && e.extId && uids.has(icsUid(e))) { await store.deleteItem("event", e.id); changed += 1; }
    return { fetched, changed, phase: Object.keys(cp.tokens).length ? "incremental" : "initial" };
  }

  /* ── writes ── */
  const zoneOf = async (conn) => (await tz()) || conn?.services?.calendar?.cp?.zone || "UTC";
  /**
   * Create an event. With a request key the event gets an id derived from it (Google accepts ids made of
   * 0-9 and a-v), so pressing Create twice, or retrying after a dropped connection, can't make two:
   * Google answers 409 for the second and the first is used.
   */
  async function insert({ call, endpoints }, conn, calId, rec, { sendUpdates = "none", meet = false, key = "" } = {}) {
    const zone = await zoneOf(conn);
    const body = toGoogle(rec, zone);
    if (key) body.id = `ash${createHash("sha256").update(`${conn.id}|${calId}|${key}`).digest("hex").slice(0, 26)}`;
    if (meet) body.conferenceData = { createRequest: { requestId: key ? body.id : randomBytes(8).toString("hex"), conferenceSolutionKey: { type: "hangoutsMeet" } } };
    let ev;
    try { ev = await call(`${endpoints.calendar}/calendars/${enc(calId)}/events`, { method: "POST", query: { sendUpdates, ...(meet ? { conferenceDataVersion: 1 } : {}) }, body }); }
    catch (e) {
      if (!(e.status === 409 && body.id)) throw e;
      ev = await call(`${endpoints.calendar}/calendars/${enc(calId)}/events/${enc(body.id)}`); // already made by the first press
    }
    const cal = (conn.services?.calendar?.cp?.cals || []).find((c) => c.id === calId);
    return putEvent(gEventId(conn.id, calId, ev.id), { ...fromGoogle(ev, { connId: conn.id, calId, calName: cal?.name || "Google", tz: zone }), ...(rec.fromMail ? { fromMail: rec.fromMail } : {}) });
  }
  async function update({ call, endpoints }, conn, prev, next, { sendUpdates = "none" } = {}) {
    const ref = gcalRef(prev);
    if (!ref) throw new ApiError("permanent", "That event isn't linked to Google");
    const zone = await zoneOf(conn);
    const body = toGoogle(next, zone);
    if (!next.attendees?.length && prev.attendees?.length) body.attendees = [];
    let ev;
    try {
      ev = await call(`${endpoints.calendar}/calendars/${enc(ref.cal)}/events/${enc(ref.id)}`, { method: "PATCH", query: { sendUpdates }, body, headers: prev.etag ? { "if-match": prev.etag } : {} });
    } catch (e) {
      if (e.status === 412) throw Object.assign(new ApiError("conflict", "This event changed in Google Calendar since it was last synced, so your change wasn't applied. Sync, then try again.", { status: 412 }), { conflict: true });
      throw e;
    }
    const cal = (conn.services?.calendar?.cp?.cals || []).find((c) => c.id === ref.cal);
    return putEvent(prev.id, { ...fromGoogle(ev, { connId: conn.id, calId: ref.cal, calName: cal?.name || prev.feed, tz: zone }), ...(prev.of ? { of: prev.of, ofDate: prev.ofDate } : {}), ...(prev.fromMail ? { fromMail: prev.fromMail } : {}) });
  }
  async function remove({ call, endpoints }, conn, prev, { sendUpdates = "none" } = {}) {
    const ref = gcalRef(prev);
    if (!ref) throw new ApiError("permanent", "That event isn't linked to Google");
    try { await call(`${endpoints.calendar}/calendars/${enc(ref.cal)}/events/${enc(ref.id)}`, { method: "DELETE", query: { sendUpdates } }); }
    catch (e) { if (e.status !== 404 && e.status !== 410) throw e; } // already gone at Google: fine
    for (const e of (await store.listItems("event")).filter((x) => x.id === prev.id || x.of === prev.id)) await store.deleteItem("event", e.id);
    return true;
  }
  /** Accept, decline or maybe: your own attendee entry only. */
  async function respond({ call, endpoints }, conn, prev, response) {
    const ref = gcalRef(prev);
    if (!ref) throw new ApiError("permanent", "That event isn't linked to Google");
    const url = `${endpoints.calendar}/calendars/${enc(ref.cal)}/events/${enc(ref.id)}`;
    const ev = await call(url);
    const attendees = (ev.attendees || []).map((a) => (a.self || String(a.email).toLowerCase() === conn.account ? { ...a, responseStatus: response } : a));
    if (!attendees.some((a) => a.responseStatus === response && (a.self || String(a.email).toLowerCase() === conn.account))) throw new ApiError("permanent", "You aren't on this event's guest list");
    const next = await call(url, { method: "PATCH", query: { sendUpdates: "all" }, body: { attendees } });
    const zone = await zoneOf(conn);
    return putEvent(prev.id, { ...fromGoogle(next, { connId: conn.id, calId: ref.cal, calName: prev.feed, tz: zone }), ...(prev.of ? { of: prev.of, ofDate: prev.ofDate } : {}) });
  }
  /** One date of a repeating event, as Google has it (an "instance"), found by its original date. */
  async function instanceOn({ call, endpoints }, conn, series, date) {
    const ref = gcalRef(series);
    if (!ref) throw new ApiError("permanent", "That event isn't linked to Google");
    const zone = await zoneOf(conn);
    const day = Date.parse(`${date}T12:00:00Z`);
    const r = await call(`${endpoints.calendar}/calendars/${enc(ref.cal)}/events/${enc(ref.id)}/instances`, { query: { timeMin: new Date(day - 2 * 86400000).toISOString(), timeMax: new Date(day + 2 * 86400000).toISOString(), maxResults: 20 } });
    const hit = (r.items || []).find((x) => origDate(x, zone) === date || (x.start?.date || (x.start?.dateTime && zoneParts(x.start.dateTime, zone).date)) === date);
    if (!hit) throw new ApiError("permanent", "Google has no occurrence of this event on that date. Sync, then try again.", { status: 404 });
    return { ref, inst: hit, zone };
  }
  /**
   * Change one date of a repeating Google event (its time, title, place…), leaving the rest of the
   * series alone. Google keeps it as an exception; here it becomes its own event linked to the series.
   */
  async function updateOccurrence(api, conn, series, date, next, { sendUpdates = "none" } = {}) {
    const { ref, inst, zone } = await instanceOn(api, conn, series, date);
    const body = toGoogle({ ...next, recur: undefined }, zone);
    delete body.recurrence;
    if (!next.attendees?.length && series.attendees?.length && next.attendees) body.attendees = [];
    const ev = await api.call(`${api.endpoints.calendar}/calendars/${enc(ref.cal)}/events/${enc(inst.id)}`, { method: "PATCH", query: { sendUpdates }, body, headers: inst.etag ? { "if-match": inst.etag } : {} });
    const cal = (conn.services?.calendar?.cp?.cals || []).find((c) => c.id === ref.cal);
    const rec = await putEvent(gEventId(conn.id, ref.cal, ev.id), { ...fromGoogle(ev, { connId: conn.id, calId: ref.cal, calName: cal?.name || series.feed, tz: zone }), of: series.id, ofDate: date });
    const s = await store.getItem("event", series.id);
    if (s?.recur) await putEvent(series.id, { ...s, recur: { ...s.recur, skip: [...new Set([...(s.recur.skip || []), date])].sort() } });
    return rec;
  }
  /** Skip one date of a repeating Google event: that occurrence is cancelled at Google; the series stays as it is. */
  async function skipOccurrence(api, conn, series, date, { sendUpdates = "none" } = {}) {
    const { ref, inst } = await instanceOn(api, conn, series, date);
    try { await api.call(`${api.endpoints.calendar}/calendars/${enc(ref.cal)}/events/${enc(inst.id)}`, { method: "DELETE", query: { sendUpdates } }); }
    catch (e) { if (e.status !== 404 && e.status !== 410) throw e; }
    const s = await store.getItem("event", series.id);
    const out = s?.recur ? await putEvent(series.id, { ...s, recur: { ...s.recur, skip: [...new Set([...(s.recur.skip || []), date])].sort() } }) : s;
    const exc = gEventId(conn.id, ref.cal, inst.id);
    if (await store.getItem("event", exc)) await store.deleteItem("event", exc);
    return out;
  }
  return { sync, insert, update, remove, respond, updateOccurrence, skipOccurrence };
}
