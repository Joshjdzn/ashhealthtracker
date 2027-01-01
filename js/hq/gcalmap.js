/* Google Calendar events ⇄ Ash HQ event records. Pure: the server's
   connector (server/gcal.mjs) and the tests use it.

   Times: Google gives an instant with an offset (timed) or a date (all-day,
   end exclusive). Ash HQ keeps local dates and times, so a timed event is
   placed in your time zone; an all-day event keeps its dates (end made
   inclusive). Repeats: an RRULE Ash HQ understands becomes a repeat rule
   (icsRule); EXDATEs and cancelled occurrences become skipped dates;
   anything Ash HQ can't express is kept as a single event, and the event
   says it repeats in a way that's only editable in Google. */

import { icsRule } from "./ics.js";

const pad = (n) => String(n).padStart(2, "0");
export function addDays(key, n) {
  const d = new Date(`${key}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
/** An instant (any ISO form) → its date and time in time zone `tz` (or this machine's). */
export function zoneParts(iso, tz) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return { date: String(iso).slice(0, 10), time: undefined };
  let f;
  try { f = new Intl.DateTimeFormat("en-CA", { timeZone: tz || undefined, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }); }
  catch { f = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }); }
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour === "24" ? "00" : p.hour}:${p.minute}` };
}
const stripHtml = (s) => String(s || "").replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>/gi, "\n\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\n{3,}/g, "\n\n").trim();

/** A stable short hash for ids. */
export function idHash(s) {
  let h1 = 0x811c9dc5, h2 = 0x1b873593;
  for (const ch of String(s)) { const c = ch.codePointAt(0); h1 = Math.imul(h1 ^ c, 16777619); h2 = Math.imul(h2 ^ c, 2246822507); }
  return ((h1 >>> 0).toString(36) + (h2 >>> 0).toString(36)).slice(0, 14);
}
/** The Ash HQ id of a Google event: one per connection, calendar and event. */
export const gEventId = (connId, calId, eventId) => `ev_g${connId.slice(1, 7)}_${idHash(`${calId}|${eventId}`)}`;
export const isGoogleEvent = (id) => /^ev_g[0-9a-f]{6}_/.test(String(id || ""));
/**
 * The UIDs a connected Google event is known by in an ICS feed of the same calendar: its iCalUID, and
 * Google's own form "<event id>@google.com" (an occurrence's id carries a date suffix: the series' UID).
 */
export function googleUids(events) {
  const out = new Set();
  for (const e of events) {
    if (!e.gcal) continue;
    if (e.ical) out.add(String(e.ical).toLowerCase());
    const id = String(e.gcal).split("|")[2];
    if (id) out.add(`${id.replace(/_\d{8}(T\d{6}Z?)?$/, "")}@google.com`.toLowerCase());
  }
  return out;
}
/** The UID an imported (ICS) event came with, without the occurrence part. */
export const icsUid = (ev) => String(ev?.extId || "").split("#")[0].toLowerCase();
export const gcalRef = (rec) => { const [conn, cal, id] = String(rec?.gcal || "").split("|"); return conn && cal && id ? { conn, cal, id } : null; };

/** EXDATE lines → dates in tz. */
export function exdates(recurrence = [], tz) {
  const out = [];
  for (const line of recurrence) {
    const m = String(line).match(/^EXDATE([^:]*):(.+)$/i);
    if (!m) continue;
    for (const v of m[2].split(",")) {
      const x = v.trim();
      if (/^\d{8}$/.test(x)) out.push(`${x.slice(0, 4)}-${x.slice(4, 6)}-${x.slice(6, 8)}`);
      else if (/^\d{8}T\d{6}Z$/.test(x)) out.push(zoneParts(`${x.slice(0, 4)}-${x.slice(4, 6)}-${x.slice(6, 8)}T${x.slice(9, 11)}:${x.slice(11, 13)}:${x.slice(13, 15)}Z`, tz).date);
      else if (/^\d{8}T\d{6}$/.test(x)) out.push(`${x.slice(0, 4)}-${x.slice(4, 6)}-${x.slice(6, 8)}`);
    }
  }
  return out;
}

/** Google Calendar's fixed event colours (colorId 1–11), so an event you coloured in Google looks the same here. */
export const GCOLORS = { 1: "#7986CB", 2: "#33B679", 3: "#8E24AA", 4: "#E67C73", 5: "#F6BF26", 6: "#F4511E", 7: "#039BE5", 8: "#616161", 9: "#3F51B5", 10: "#0B8043", 11: "#D50000" };
/** A Google event → Ash HQ event fields (no id/createdAt). ctx: { connId, calId, calName, tz } */
export function fromGoogle(ev, { connId, calId, calName = "", tz } = {}) {
  const timed = !!ev.start?.dateTime;
  const s = timed ? zoneParts(ev.start.dateTime, tz) : { date: ev.start?.date };
  const e = timed ? zoneParts(ev.end?.dateTime || ev.start.dateTime, tz) : { date: ev.end?.date ? addDays(ev.end.date, -1) : ev.start?.date };
  const rrule = (ev.recurrence || []).find((x) => /^RRULE:/i.test(x));
  let recur;
  let unsupported = false;
  if (rrule) {
    // Google applies BYDAY in the event's own zone. Where that zone's date differs from yours (a 7am
    // Tuesday event in Lisbon is Monday night in Los Angeles), the weekdays move by the same day.
    const own = timed ? (ev.start.timeZone ? zoneParts(ev.start.dateTime, ev.start.timeZone).date : String(ev.start.dateTime).slice(0, 10)) : s.date;
    const shift = timed && own && s.date ? Math.round((Date.parse(`${s.date}T12:00:00Z`) - Date.parse(`${own}T12:00:00Z`)) / 86400000) : 0;
    recur = icsRule(rrule.replace(/^RRULE:/i, ""), own || s.date) || undefined;
    if (!recur) unsupported = true;
    else {
      if (shift && recur.freq === "weekly") recur.days = [...new Set(recur.days.map((d) => (((d + shift) % 7) + 7) % 7))].sort();
      else if (shift && recur.freq === "weekdays") { recur = { ...recur, freq: "weekly", days: [1, 2, 3, 4, 5].map((d) => (((d + shift) % 7) + 7) % 7).sort() }; }
      const skip = exdates(ev.recurrence, tz); if (skip.length) recur.skip = skip;
    }
  }
  const video = ev.hangoutLink || ev.conferenceData?.entryPoints?.find((x) => x.entryPointType === "video")?.uri;
  const notes = stripHtml(ev.description);
  return {
    title: String(ev.summary || "(No title)").slice(0, 300),
    color: GCOLORS[ev.colorId] || undefined, // read only: a colour chosen here never changes Google's
    notes: [notes, unsupported ? "Repeats in a way Ash HQ can't show: open it in Google Calendar to see every date." : ""].filter(Boolean).join("\n\n").slice(0, 8000) || undefined,
    location: ev.location ? String(ev.location).slice(0, 300) : undefined,
    allDay: !timed, start: s.date, startTime: timed ? s.time : undefined,
    end: e.date && e.date !== s.date && e.date > s.date ? e.date : undefined, endTime: timed ? e.time : undefined,
    status: ev.status === "tentative" ? "tentative" : ev.status === "cancelled" ? "cancelled" : "confirmed",
    recur,
    gcal: `${connId}|${calId}|${ev.id}`.slice(0, 400), etag: ev.etag ? String(ev.etag).slice(0, 200) : undefined,
    ical: ev.iCalUID ? String(ev.iCalUID).slice(0, 300) : undefined,
    feed: String(calName || "Google").slice(0, 60), source: "external",
    private: /^(private|confidential)$/.test(ev.visibility || "") || undefined,
    attendees: (ev.attendees || []).slice(0, 100).filter((a) => a.email).map((a) => ({ email: String(a.email).toLowerCase(), name: a.displayName || undefined, status: ["needsAction", "accepted", "declined", "tentative"].includes(a.responseStatus) ? a.responseStatus : undefined, optional: a.optional || undefined, self: a.self || undefined })),
    organizer: ev.organizer?.email || undefined,
    transparent: ev.transparency === "transparent" || undefined,
    video: video && /^https:\/\//.test(video) ? video.slice(0, 500) : undefined,
    remind: ev.reminders?.overrides?.length ? ev.reminders.overrides[0].minutes : undefined,
    link: ev.htmlLink && /^https:\/\//.test(ev.htmlLink) ? ev.htmlLink.slice(0, 500) : undefined,
  };
}

const DAY = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
/** An Ash HQ repeat rule → an RRULE line, or null when Google can't express it the same way. */
export function recurToRRULE(r) {
  if (!r) return null;
  const parts = [];
  if (r.freq === "daily") parts.push("FREQ=DAILY");
  else if (r.freq === "weekdays") parts.push("FREQ=WEEKLY", "BYDAY=MO,TU,WE,TH,FR");
  else if (r.freq === "weekly") parts.push("FREQ=WEEKLY", ...(r.days?.length ? [`BYDAY=${r.days.map((d) => DAY[d]).join(",")}`] : []));
  else if (r.freq === "monthly") parts.push("FREQ=MONTHLY", ...(r.day ? [`BYMONTHDAY=${r.day}`] : []));
  else if (r.freq === "yearly") parts.push("FREQ=YEARLY");
  else if (r.freq === "every") parts.push("FREQ=DAILY");
  else return null;
  if (r.interval > 1) parts.push(`INTERVAL=${r.interval}`);
  if (r.until) parts.push(`UNTIL=${r.until.replace(/-/g, "")}`);
  else if (r.count) parts.push(`COUNT=${r.count}`);
  return `RRULE:${parts.join(";")}`;
}

/** Ash HQ event fields → a Google event body (for insert or patch). tz: your time zone. */
export function toGoogle(rec, tz) {
  const body = { summary: rec.title || "(No title)", description: rec.notes || "", location: rec.location || "" };
  const zone = rec.tz || tz || "UTC";
  if (rec.allDay) {
    body.start = { date: rec.start };
    body.end = { date: addDays(rec.end && rec.end > rec.start ? rec.end : rec.start, 1) };
  } else {
    const st = rec.startTime || "09:00";
    let et = rec.endTime;
    let endDate = rec.end || rec.start;
    if (!et) { const [h, m] = st.split(":").map(Number); const t = h * 60 + m + 60; et = `${pad(Math.floor(t / 60) % 24)}:${pad(t % 60)}`; if (t >= 1440) endDate = addDays(rec.start, 1); }
    body.start = { dateTime: `${rec.start}T${st}:00`, timeZone: zone };
    body.end = { dateTime: `${endDate}T${et}:00`, timeZone: zone };
  }
  const rule = recurToRRULE(rec.recur);
  if (rule) body.recurrence = [rule, ...(rec.recur?.skip || []).map((d) => (rec.allDay ? `EXDATE;VALUE=DATE:${d.replace(/-/g, "")}` : `EXDATE;TZID=${zone}:${d.replace(/-/g, "")}T${(rec.startTime || "09:00").replace(":", "")}00`))];
  if (rec.attendees?.length) body.attendees = rec.attendees.map((a) => ({ email: a.email, ...(a.name ? { displayName: a.name } : {}), ...(a.optional ? { optional: true } : {}), ...(a.self ? { self: true, responseStatus: a.status || "accepted" } : {}) }));
  if (rec.remind != null) body.reminders = { useDefault: false, overrides: [{ method: "popup", minutes: rec.remind }] };
  body.visibility = rec.private ? "private" : "default";
  body.transparency = rec.transparent ? "transparent" : "opaque";
  if (rec.status === "tentative") body.status = "tentative";
  return body;
}
