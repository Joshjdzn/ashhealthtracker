/* ──────────────────────────────────────────────────────────────────────────
   Reading .ics files (RFC 5545) into Ash HQ events: a read-only copy of
   another calendar. Nothing is ever written back to where it came from.

   Covers what calendar apps export: VEVENT with SUMMARY, DTSTART/DTEND
   (dates, UTC times, floating times and TZID times), LOCATION, DESCRIPTION,
   UID, STATUS and simple RRULEs (DAILY, WEEKLY with BYDAY, MONTHLY, YEARLY,
   INTERVAL, UNTIL). Rules beyond that import as a single event, said so in
   its notes, rather than guessed at.
   ────────────────────────────────────────────────────────────────────────── */

const DAYS = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };
const pad = (n) => String(n).padStart(2, "0");
const keyOfDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Lines unfolded (a line starting with a space or tab continues the one before). */
function unfold(text) {
  return String(text || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").replace(/\n[ \t]/g, "").split("\n");
}
const unescape = (v) => v.replace(/\\n/gi, "\n").replace(/\\([,;\\])/g, "$1");

/** "DTSTART;TZID=Europe/Paris:20261230T090000" → { name, params, value } */
function parseLine(line) {
  const i = line.indexOf(":");
  if (i < 0) return null;
  const [name, ...ps] = line.slice(0, i).split(";");
  const params = Object.fromEntries(ps.map((p) => { const [k, ...v] = p.split("="); return [k.toUpperCase(), v.join("=").replace(/^"|"$/g, "")]; }));
  return { name: name.toUpperCase(), params, value: line.slice(i + 1) };
}

/** A DTSTART/DTEND value → { date, time|null, tz|null } in local terms. */
export function icsTime(value, params = {}) {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(String(value).trim());
  if (!m) return null;
  const [, y, mo, d, h, mi, , z] = m;
  if (params.VALUE === "DATE" || h == null) return { date: `${y}-${mo}-${d}`, time: null, tz: null };
  if (z) { // UTC: shown at this device's local time
    const t = new Date(Date.UTC(+y, +mo - 1, +d, +h, +mi));
    return { date: keyOfDate(t), time: `${pad(t.getHours())}:${pad(t.getMinutes())}`, tz: null };
  }
  return { date: `${y}-${mo}-${d}`, time: `${h}:${mi}`, tz: params.TZID || null };
}

/** An RRULE → an Ash HQ repeat rule, or null when it's beyond what's supported. */
export function icsRule(rrule, startKey) {
  const p = Object.fromEntries(String(rrule).split(";").map((x) => x.split("=")).filter((x) => x.length === 2).map(([k, v]) => [k.toUpperCase(), v]));
  const interval = Math.max(1, Math.min(366, Number(p.INTERVAL) || 1));
  const until = p.UNTIL ? icsTime(p.UNTIL.replace(/Z$/, ""), { VALUE: p.UNTIL.length === 8 ? "DATE" : undefined })?.date : undefined;
  if (p.COUNT || p.BYSETPOS || p.BYMONTHDAY?.includes(",") || p.BYHOUR) return null;
  const rule = { interval };
  if (until) rule.until = until;
  if (p.FREQ === "DAILY") return { ...rule, freq: "daily" };
  if (p.FREQ === "WEEKLY") {
    const days = p.BYDAY ? p.BYDAY.split(",").map((d) => DAYS[d.slice(-2)]).filter((d) => d != null) : [new Date(`${startKey}T12:00:00`).getDay()];
    return { ...rule, freq: "weekly", days: [...new Set(days)].sort() };
  }
  if (p.FREQ === "MONTHLY" && !p.BYDAY) return { ...rule, freq: "monthly" };
  if (p.FREQ === "YEARLY" && !p.BYDAY) return { ...rule, freq: "yearly" };
  return null;
}

/**
 * The events in an .ics file as Ash HQ event records (no ids: the caller
 * matches them to earlier imports by extId + feed).
 * → { events: [...], skipped: n }
 */
export function parseICS(text, feed = "Imported") {
  const events = [];
  let skipped = 0, cur = null, depth = 0;
  for (const raw of unfold(text)) {
    if (!raw.trim()) continue;
    const line = parseLine(raw);
    if (!line) continue;
    if (line.name === "BEGIN") { if (line.value === "VEVENT") { cur = {}; depth = 0; } else if (cur) depth += 1; continue; }
    if (line.name === "END") {
      if (line.value === "VEVENT" && cur) {
        const ev = toEvent(cur, feed);
        if (ev) events.push(ev); else skipped += 1;
        cur = null;
      } else if (cur) depth -= 1;
      continue;
    }
    if (!cur || depth > 0) continue; // ignore VALARM and other nested blocks
    cur[line.name] = cur[line.name] || line;
  }
  return { events: events.slice(0, 5000), skipped: skipped + Math.max(0, events.length - 5000) };
}

function toEvent(c, feed) {
  if (!c.DTSTART) return null;
  const s = icsTime(c.DTSTART.value, c.DTSTART.params);
  if (!s) return null;
  const e = c.DTEND ? icsTime(c.DTEND.value, c.DTEND.params) : null;
  const allDay = !s.time;
  let end;
  if (e) {
    // an all-day DTEND is exclusive (the day after)
    const endDate = allDay ? keyOfDate(new Date(new Date(`${e.date}T12:00:00`).getTime() - 86400000)) : e.date;
    if (endDate > s.date) end = endDate;
  }
  const status = c.STATUS?.value?.toUpperCase();
  const notes = [c.DESCRIPTION ? unescape(c.DESCRIPTION.value) : ""];
  let recur;
  if (c.RRULE) {
    recur = icsRule(c.RRULE.value, s.date) || undefined;
    if (!recur) notes.push("(Repeats in the original calendar on a pattern Ash HQ doesn't copy; only the first date was imported.)");
  }
  return {
    title: unescape(c.SUMMARY?.value || "Untitled event").slice(0, 300),
    start: s.date, startTime: s.time || undefined, end, endTime: e?.time || undefined,
    allDay, tz: s.tz || undefined,
    location: c.LOCATION ? unescape(c.LOCATION.value).slice(0, 300) : undefined,
    notes: notes.filter(Boolean).join("\n\n").slice(0, 8000) || undefined,
    status: status === "CANCELLED" ? "cancelled" : status === "TENTATIVE" ? "tentative" : "confirmed",
    recur, extId: (c.UID?.value || `${s.date}-${c.SUMMARY?.value || ""}`).slice(0, 300), feed: feed.slice(0, 60),
  };
}
